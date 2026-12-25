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
import { DerivedWriteQueue, scheduleWhenIdle } from './DerivedWriteQueue.js';
import { cloneForCache } from './MemoryDerivedCache.js';

export const DEFAULT_MAX_QUEUED_WRITE_BYTES = 32 * 1024 * 1024;

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/** A domain stopped by its write cost tries one write again after this long. */
const WRITE_RETRY_MS = 10_000;
/** A load has no gameplay to protect, and its results are what the next load wants to find. */
const LOADING_PENDING_WRITES = 64;
const LOADING_WRITE_CONCURRENCY = 4;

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
    maxQueuedWriteBytes = DEFAULT_MAX_QUEUED_WRITE_BYTES,
    scheduleIdle = scheduleWhenIdle,
    now = nowMs,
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
    this.writeConcurrency = writeConcurrency;
    this.now = now;
    this.loading = false;
    this.readGate = new AsyncSemaphore(readConcurrency);
    this.writeGate = new AsyncSemaphore(writeConcurrency);
    this.inFlightReads = new Map();
    this.inFlightCreates = new Map();
    this.inFlightWriteKeys = new Set();
    this.pendingWrites = new Set();
    this.writeQueue = new DerivedWriteQueue({
      maxBytes: maxQueuedWriteBytes,
      onDrop: ({ key }) => this.metrics.recordWriteBackpressureDrop(key.domain),
    });
    this.scheduleIdle = scheduleIdle;
    this.drainScheduled = false;
    this.activeFlushes = 0;
    this.observedWriteCostMs = new Map();
    this.observedWriteBytes = new Map();
    /** When a domain stopped by its write cost may try again. */
    this.writeRetryAt = new Map();
    this.warned = new Set();
    this.clearEpoch = 0;
    this.disposed = false;
  }

  /** While a load is boosted, keep its results whatever a write costs; gameplay restores the caps. */
  setLoading(active) {
    if (active === this.loading) return;
    this.loading = active;
    this.writeGate.limit = Math.max(1, Math.floor(active
      ? Math.max(this.writeConcurrency, LOADING_WRITE_CONCURRENCY) : this.writeConcurrency));
    this.drainQueue();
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
      // The key list answers a miss without a turn in the read gate, so generation starts at once.
      await this.persistentStore.whenIndexed?.();
      if (this.persistentStore.mayHave?.(key.id) === false) {
        this.metrics.recordMiss(key.domain, { lookupMs: nowMs() - lookupStart });
        return null;
      }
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
    // A write during a load competes with the load; it says nothing about one during play.
    if (!this.loading && Number.isFinite(totalWriteMs) && totalWriteMs >= 0) {
      const prev = this.observedWriteCostMs.get(domain);
      // A retry after a block is judged on its own: the average is what blocked the domain.
      const next = prev === undefined || this.writeRetryAt.has(domain) ? totalWriteMs : prev * 0.7 + totalWriteMs * 0.3;
      this.observedWriteCostMs.set(domain, next);
      this.writeRetryAt.delete(domain);
    }
    if (Number.isFinite(byteLength) && byteLength >= 0) {
      this.observedWriteBytes.set(domain, byteLength);
    }
  }

  /** The part of admission that never changes for a value, so it can be asked before queueing. */
  isWorthPersisting(generateMs) {
    if (!this.persistentStore || !this.enabled || this.disposed) return false;
    return !(this.minGenerateMs > 0 && Number.isFinite(generateMs) && generateMs < this.minGenerateMs);
  }

  shouldAdmitPersistent(generateMs, domain = null) {
    if (!this.isWorthPersisting(generateMs)) return false;
    if (this.loading || !domain) return true;
    const observedMs = this.observedWriteCostMs.get(domain);
    if (observedMs === undefined) return true;
    const tooSlow = Number.isFinite(this.maxWriteCostMs) && observedMs > this.maxWriteCostMs;
    const notWorthIt = Number.isFinite(this.maxWriteToGenerateRatio) && generateMs > 0
      && observedMs / generateMs > this.maxWriteToGenerateRatio;
    if (!tooSlow && !notWorthIt) return true;
    return this.admitRetry(domain);
  }

  /** A stopped domain measures nothing, so without a retry one slow spell stopped it for the session. */
  admitRetry(domain) {
    const now = this.now();
    const retryAt = this.writeRetryAt.get(domain);
    if (retryAt !== undefined && now >= retryAt) {
      this.writeRetryAt.set(domain, now + WRITE_RETRY_MS);
      return true;
    }
    if (retryAt === undefined) this.writeRetryAt.set(domain, now + WRITE_RETRY_MS);
    return false;
  }

  async put(key, value, codec, {
    generateMs = 0,
    _skipMemoryPut = false,
    _clearEpoch = this.clearEpoch,
  } = {}) {
    if (!this.enabled || this.disposed || _clearEpoch !== this.clearEpoch) return false;
    // This value is newer than one still waiting for a slot.
    this.writeQueue.discard(key.id);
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

    if (!this.loading
        && Number.isFinite(this.maxWriteToGenerateRatio)
        && generateMs > 0
        && encodeMs / generateMs > this.maxWriteToGenerateRatio) {
      return false;
    }

    // Timed from its turn, not from the queue: a wait behind other writes is not this write's cost.
    let writeStart = nowMs();
    try {
      const writeResult = await this.writeGate.run(() => {
        writeStart = nowMs();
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
   * Fire-and-forget asynchronous publication with deduplication. When every write
   * slot is taken the value waits in a byte-limited queue, so a fast camera sweep
   * neither loses its pages nor holds unbounded memory. Resolves to whether the
   * value was saved, which for a queued one is only known once its turn has come.
   */
  putAsync(key, value, codec, options = {}) {
    if (!this.enabled || this.disposed) return Promise.resolve(false);
    // Always populate L1 memory immediately even if persistent write is throttled.
    const estimatedBytes = codec.estimateBytes ? codec.estimateBytes(value) : 0;
    const inMemory = this.memoryStore?.put(key.id, value, estimatedBytes);

    // A key that is already waiting was accepted before; only its value is newer.
    if (options.speculative && !this.loading && !this.writeQueue.has(key.id)) {
      return Promise.resolve(false);
    }

    if (this.inFlightWriteKeys.has(key.id)) {
      return Promise.resolve(false);
    }
    if (!this.isWorthPersisting(options.generateMs ?? 0)) {
      this.writeQueue.discard(key.id);
      return Promise.resolve(false);
    }
    const slotFree = this.hasWriteSlot();
    if (!slotFree && !this.writeQueue.fits(estimatedBytes)) {
      this.writeQueue.discard(key.id);
      this.metrics.recordWriteBackpressureDrop(key.domain);
      return Promise.resolve(false);
    }

    // Later edits must not reach the write. The memory store has just made such a copy.
    const snapshot = (inMemory ? this.memoryStore.peek?.(key.id) : null) ?? cloneForCache(value);
    if (slotFree) return this.startWrite(key, snapshot, codec, options);
    this.metrics.recordWriteQueued(key.domain);
    return this.writeQueue.push({ key, value: snapshot, codec, options, byteLength: estimatedBytes });
  }

  hasWriteSlot() {
    return this.pendingWrites.size < (this.loading
      ? Math.max(LOADING_PENDING_WRITES, this.maxPendingWrites) : this.maxPendingWrites);
  }

  /** Takes a slot for a value that nothing else changes. */
  startWrite(key, snapshot, codec, options) {
    const clearEpoch = this.clearEpoch;
    this.inFlightWriteKeys.add(key.id);
    const task = this.put(key, snapshot, codec, {
      ...options,
      _skipMemoryPut: true,
      _clearEpoch: clearEpoch,
    })
      .catch(() => false)
      .finally(() => {
        // After a clear the same key may be in flight again, for a newer write.
        if (clearEpoch === this.clearEpoch) this.inFlightWriteKeys.delete(key.id);
        this.pendingWrites.delete(task);
        this.drainQueue();
      });
    this.pendingWrites.add(task);
    return task;
  }

  startQueuedWrite() {
    const { key, value, codec, options, settle } = this.writeQueue.shift();
    this.startWrite(key, value, codec, options).then((saved) => {
      if (saved) this.metrics.recordWriteDrained(key.domain);
      settle(saved);
    });
  }

  /** A load or a flush fills every free slot at once; play starts one write per idle turn. */
  drainQueue() {
    if (this.disposed) return;
    if (this.loading || this.activeFlushes > 0) {
      while (this.writeQueue.size > 0 && this.hasWriteSlot()) this.startQueuedWrite();
      return;
    }
    if (this.drainScheduled || this.writeQueue.size === 0 || !this.hasWriteSlot()) return;
    this.drainScheduled = true;
    this.scheduleIdle(() => {
      this.drainScheduled = false;
      if (this.disposed) return;
      if (this.writeQueue.size > 0 && this.hasWriteSlot()) this.startQueuedWrite();
      this.drainQueue();
    });
  }

  /** Waits for every write accepted so far, queued ones included. */
  async flushWrites() {
    const accepted = [...this.pendingWrites, ...this.writeQueue.results()];
    this.activeFlushes += 1;
    try {
      this.drainQueue();
      await Promise.allSettled(accepted);
    } finally {
      this.activeFlushes -= 1;
      this.drainQueue();
    }
  }

  async clear() {
    this.clearEpoch += 1;
    this.writeQueue.clear();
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
      writeQueue: this.writeQueue.getStats(),
      memory: this.memoryStore?.getStats?.() ?? null,
      persistent: this.persistentStore?.getStats?.() ?? null,
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.writeQueue.clear();
    this.memoryStore?.clear?.();
    this.persistentStore?.dispose?.();
    this.inFlightReads.clear();
    this.inFlightCreates.clear();
    this.inFlightWriteKeys.clear();
  }
}
