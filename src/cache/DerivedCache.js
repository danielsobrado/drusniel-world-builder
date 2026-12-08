import {
  CacheQuotaError,
  isQuotaExceededError,
} from './DerivedCacheErrors.js';
import {
  DEFAULT_MAX_RECORD_BYTES,
  RECORD_HEADER_BYTES,
  decodeDerivedRecord,
  encodeDerivedRecord,
} from './DerivedCacheRecord.js';
import { bytesEqual, sha256Bytes } from './DerivedCacheKey.js';
import { DerivedCacheMetrics } from './DerivedCacheMetrics.js';
import { cloneForCache } from './MemoryDerivedCache.js';

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

class AsyncSemaphore {
  constructor(limit) {
    this.limit = Math.max(1, Math.floor(limit));
    this.active = 0;
    this.waiters = [];
  }

  async run(task) {
    if (this.active >= this.limit) {
      await new Promise((resolve) => this.waiters.push(resolve));
    }
    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      const next = this.waiters.shift();
      if (next) next();
    }
  }
}

/**
 * Domain-agnostic tiered Derived Data Cache:
 *   L1: Byte-budgeted MemoryDerivedCache
 *   L2: Disposable IndexedDbDerivedCacheStore (optional)
 *
 * Every storage failure, corruption, version mismatch, or quota error degrades
 * transparently to a cache miss — authoritative state is never owned here.
 */
export class DerivedCache {
  constructor({
    memoryStore = null,
    persistentStore = null,
    metrics = new DerivedCacheMetrics(),
    logger = console,
    enabled = true,
    maxRecordBytes = DEFAULT_MAX_RECORD_BYTES,
    compression = 'auto',
    minGenerateMs = 0,
    maxWriteToGenerateRatio = Infinity,
    maxWriteCostMs = Infinity,
    readConcurrency = 4,
    writeConcurrency = 1,
    maxPendingWrites = 8,
  } = {}) {
    this.memoryStore = memoryStore;
    this.persistentStore = persistentStore;
    this.metrics = metrics;
    this.logger = logger;
    this.enabled = enabled;
    this.maxRecordBytes = maxRecordBytes;
    this.compression = compression;
    this.minGenerateMs = minGenerateMs;
    this.maxWriteToGenerateRatio = maxWriteToGenerateRatio;
    this.maxWriteCostMs = maxWriteCostMs;
    this.maxPendingWrites = Math.max(1, Math.floor(maxPendingWrites));
    this.readGate = new AsyncSemaphore(readConcurrency);
    this.writeGate = new AsyncSemaphore(writeConcurrency);
    this.inFlightReads = new Map();
    this.inFlightCreates = new Map();
    this.inFlightWriteKeys = new Set();
    this.pendingWrites = new Set();
    this.observedWriteCostMs = new Map();
    this.observedWriteBytes = new Map();
    this.warned = new Set();
    this.clearEpoch = 0;
    this.disposed = false;
  }

  warnOnce(kind, message, context) {
    if (this.warned.has(kind)) return;
    this.warned.add(kind);
    this.logger?.warn?.(message, context);
  }

  async get(key, codec) {
    if (!this.enabled || this.disposed) return null;

    if (this.memoryStore) {
      const memHit = this.memoryStore.get(key.id);
      if (memHit !== null) {
        const bytes = codec.estimateBytes ? codec.estimateBytes(memHit) : 0;
        this.metrics.recordHit('memory', key.domain, { bytes });
        return memHit;
      }
    }

    if (!this.persistentStore) {
      this.metrics.recordMiss(key.domain);
      return null;
    }

    const existingRead = this.inFlightReads.get(key.id);
    if (existingRead) return existingRead;

    const clearEpoch = this.clearEpoch;
    const readTask = this.readFromPersistent(key, codec, clearEpoch).finally(() => {
      this.inFlightReads.delete(key.id);
    });
    this.inFlightReads.set(key.id, readTask);
    return readTask;
  }

  async readFromPersistent(key, codec, clearEpoch = this.clearEpoch) {
    const lookupStart = nowMs();
    let stored;
    try {
      stored = await this.readGate.run(() => this.persistentStore.get(key.id));
    } catch (error) {
      this.warnOnce('persistent-read', 'Derived cache persistent read failed; continuing without cache.', {
        cacheKey: key.id,
        domain: key.domain,
        error,
      });
      this.metrics.recordMiss(key.domain, { lookupMs: nowMs() - lookupStart });
      return null;
    }

    const lookupMs = nowMs() - lookupStart;
    if (!stored) {
      this.metrics.recordMiss(key.domain, { lookupMs });
      return null;
    }

    const decodeStart = nowMs();
    try {
      const envelope = await decodeDerivedRecord(stored.bytes, {
        expectedRecipeHashBytes: key.hashBytes,
        expectedArtifactType: codec.artifactType,
        expectedSchema: key.schema,
        maxRecordBytes: this.maxRecordBytes,
      });
      const value = codec.decode(envelope.payload, key);
      if (this.disposed || clearEpoch !== this.clearEpoch) return null;
      const decodeMs = nowMs() - decodeStart;
      const estimatedBytes = codec.estimateBytes ? codec.estimateBytes(value) : stored.byteLength;
      this.memoryStore?.put(key.id, value, estimatedBytes);
      this.metrics.recordHit('persistent', key.domain, {
        bytes: stored.byteLength,
        lookupMs,
        decodeMs,
        savedGenerateMs: stored.generateMs ?? 0,
      });
      return value;
    } catch (error) {
      if (this.disposed || clearEpoch !== this.clearEpoch) return null;
      this.metrics.recordCorrupt(key.domain);
      this.logger?.warn?.('Discarding invalid derived cache record.', {
        cacheKey: key.id,
        domain: key.domain,
        error,
      });
      await this.persistentStore.delete(key.id).catch(() => {});
      this.metrics.recordMiss(key.domain, { lookupMs });
      return null;
    }
  }

  recordObservedWriteCost(domain, totalWriteMs, byteLength) {
    if (Number.isFinite(totalWriteMs) && totalWriteMs >= 0) {
      const prev = this.observedWriteCostMs.get(domain);
      const next = prev === undefined ? totalWriteMs : prev * 0.7 + totalWriteMs * 0.3;
      this.observedWriteCostMs.set(domain, next);
    }
    if (Number.isFinite(byteLength) && byteLength >= 0) {
      this.observedWriteBytes.set(domain, byteLength);
    }
  }

  shouldAdmitPersistent(generateMs, domain = null) {
    if (!this.persistentStore || !this.enabled || this.disposed) return false;
    if (this.minGenerateMs > 0 && Number.isFinite(generateMs) && generateMs < this.minGenerateMs) {
      return false;
    }
    if (domain) {
      const observedMs = this.observedWriteCostMs.get(domain);
      if (observedMs !== undefined) {
        if (Number.isFinite(this.maxWriteCostMs) && observedMs > this.maxWriteCostMs) {
          return false;
        }
        if (Number.isFinite(this.maxWriteToGenerateRatio)
            && generateMs > 0
            && observedMs / generateMs > this.maxWriteToGenerateRatio) {
          return false;
        }
      }
    }
    return true;
  }

  async put(key, value, codec, {
    generateMs = 0,
    _skipMemoryPut = false,
    _clearEpoch = this.clearEpoch,
  } = {}) {
    if (!this.enabled || this.disposed || _clearEpoch !== this.clearEpoch) return false;
    if (!_skipMemoryPut) {
      const estimatedBytes = codec.estimateBytes ? codec.estimateBytes(value) : 0;
      this.memoryStore?.put(key.id, value, estimatedBytes);
    }

    if (!this.shouldAdmitPersistent(generateMs, key.domain)) {
      return false;
    }

    const encodeStart = nowMs();
    let record;
    let rawPayloadBytes = 0;
    try {
      const payload = codec.encode(value, key);
      rawPayloadBytes = payload.byteLength;
      record = await encodeDerivedRecord({
        artifactType: codec.artifactType,
        compression: this.compression,
        generatorSchema: key.schema,
        recipeHashBytes: key.hashBytes,
        payload,
        maxRecordBytes: this.maxRecordBytes,
      });
    } catch (error) {
      this.warnOnce('encode-error', 'Derived cache encode skipped.', {
        cacheKey: key.id,
        domain: key.domain,
        error,
      });
      return false;
    }
    const encodeMs = nowMs() - encodeStart;
    if (this.disposed || _clearEpoch !== this.clearEpoch) return false;

    if (Number.isFinite(this.maxWriteToGenerateRatio)
        && generateMs > 0
        && encodeMs / generateMs > this.maxWriteToGenerateRatio) {
      return false;
    }

    const writeStart = nowMs();
    try {
      const writeResult = await this.writeGate.run(() => {
        if (this.disposed || _clearEpoch !== this.clearEpoch) {
          return { stored: false };
        }
        return this.persistentStore.put(key.id, record, {
          domain: key.domain,
          generateMs,
        });
      });
      const writeMs = nowMs() - writeStart;
      this.recordObservedWriteCost(key.domain, encodeMs + writeMs, record.byteLength);
      if (this.disposed || _clearEpoch !== this.clearEpoch) return false;
      if (writeResult?.stored) {
        const storedPayloadBytes = Math.max(0, record.byteLength - RECORD_HEADER_BYTES);
        this.metrics.recordWrite(key.domain, {
          bytes: record.byteLength,
          compressionSavedBytes: Math.max(0, rawPayloadBytes - storedPayloadBytes),
          encodeMs,
          writeMs,
          evictedCount: writeResult.evictedCount ?? 0,
          evictedBytes: writeResult.evictedBytes ?? 0,
        });
        return true;
      }
      return false;
    } catch (error) {
      if (error instanceof CacheQuotaError || isQuotaExceededError(error)) {
        this.metrics.recordQuotaSkip(key.domain);
        this.warnOnce('quota', 'Derived cache persistent quota reached; using memory-only mode.', {
          cacheKey: key.id,
          domain: key.domain,
          error,
        });
      } else {
        this.warnOnce('persistent-write', 'Derived cache write skipped.', {
          cacheKey: key.id,
          domain: key.domain,
          error,
        });
      }
      return false;
    }
  }

  /**
   * Fire-and-forget asynchronous publication with deduplication and bounded
   * backpressure so fast camera sweeps cannot accumulate unbounded write queues.
   */
  putAsync(key, value, codec, options = {}) {
    if (!this.enabled || this.disposed) return Promise.resolve(false);
    const clearEpoch = this.clearEpoch;
    // Always populate L1 memory immediately even if persistent write is throttled.
    const estimatedBytes = codec.estimateBytes ? codec.estimateBytes(value) : 0;
    this.memoryStore?.put(key.id, value, estimatedBytes);

    if (options.speculative) {
      return Promise.resolve(false);
    }

    if (this.inFlightWriteKeys.has(key.id)) {
      return Promise.resolve(false);
    }
    if (this.pendingWrites.size >= this.maxPendingWrites) {
      this.metrics.recordWriteBackpressureDrop(key.domain);
      return Promise.resolve(false);
    }

    const safeSnapshot = cloneForCache(value);
    this.inFlightWriteKeys.add(key.id);
    const task = this.put(key, safeSnapshot, codec, {
      ...options,
      _skipMemoryPut: true,
      _clearEpoch: clearEpoch,
    })
      .catch(() => false)
      .finally(() => {
        this.inFlightWriteKeys.delete(key.id);
        this.pendingWrites.delete(task);
      });
    this.pendingWrites.add(task);
    return task;
  }

  async flushWrites() {
    await Promise.allSettled([...this.pendingWrites]);
  }

  async clear() {
    this.clearEpoch += 1;
    this.memoryStore?.clear?.();
    this.inFlightReads.clear();
    this.inFlightCreates.clear();
    this.inFlightWriteKeys.clear();
    if (this.persistentStore?.clear) {
      await this.persistentStore.clear().catch(() => {});
    }
  }

  /**
   * Verifies that two independently generated values for the same recipe key
   * produce bit-identical encoded payloads (SHA-256 output hash match).
   */
  async verifyDeterminism(key, codec, valueA, valueB) {
    const [hashA, hashB] = await Promise.all([
      sha256Bytes(codec.encode(valueA, key)),
      sha256Bytes(codec.encode(valueB, key)),
    ]);
    const match = bytesEqual(hashA, hashB);
    if (!match) {
      this.metrics.recordDeterminismMismatch(key.domain);
      this.logger?.warn?.('Derived cache determinism mismatch detected for recipe key.', {
        cacheKey: key.id,
        domain: key.domain,
      });
    }
    return match;
  }

  /**
   * Single-flight helper: coalesces concurrent requests for the same recipe key.
   */
  async getOrCreate(key, codec, factory) {
    const cached = await this.get(key, codec);
    if (cached !== null) return { value: cached, hit: true };

    const existing = this.inFlightCreates.get(key.id);
    if (existing) return existing;

    const clearEpoch = this.clearEpoch;
    const task = (async () => {
      const genStart = nowMs();
      const value = await factory();
      const generateMs = nowMs() - genStart;
      if (!this.disposed && clearEpoch === this.clearEpoch) {
        this.metrics.recordGenerate(key.domain, generateMs);
        this.putAsync(key, value, codec, { generateMs });
      }
      return { value, hit: false, generateMs };
    })().finally(() => {
      this.inFlightCreates.delete(key.id);
    });

    this.inFlightCreates.set(key.id, task);
    return task;
  }

  getStats() {
    return {
      enabled: this.enabled,
      metrics: this.metrics.snapshot(),
      memory: this.memoryStore?.getStats?.() ?? null,
      persistent: this.persistentStore?.getStats?.() ?? null,
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.memoryStore?.clear?.();
    this.persistentStore?.dispose?.();
    this.inFlightReads.clear();
    this.inFlightCreates.clear();
    this.inFlightWriteKeys.clear();
  }
}
