import { DEFAULT_MAX_QUEUED_WRITE_BYTES, DerivedCache } from './DerivedCache.js';
import { DerivedCacheMetrics } from './DerivedCacheMetrics.js';
import { IndexedDbDerivedCacheStore } from './IndexedDbDerivedCacheStore.js';
import { MemoryDerivedCache } from './MemoryDerivedCache.js';

export const DEFAULT_DERIVED_CACHE_CONFIG = Object.freeze({
  enabled: true,
  memory: Object.freeze({
    maxBytes: 64 * 1024 * 1024,
  }),
  persistent: Object.freeze({
    enabled: true,
    backend: 'indexeddb',
    maxBytes: 256 * 1024 * 1024,
    highWatermark: 0.9,
    lowWatermark: 0.75,
  }),
  admission: Object.freeze({
    minGenerateMs: 1.5,
    maxWriteToGenerateRatio: 0.75,
    maxWriteCostMs: 50,
  }),
  records: Object.freeze({
    maxBytes: 16 * 1024 * 1024,
    compression: 'auto',
  }),
  integrity: Object.freeze({
    hash: 'sha256',
  }),
  concurrency: Object.freeze({
    reads: 4,
    writes: 1,
    maxPendingWrites: 8,
    maxQueuedWriteBytes: DEFAULT_MAX_QUEUED_WRITE_BYTES,
  }),
});

export function createDerivedCache(config = DEFAULT_DERIVED_CACHE_CONFIG, {
  indexedDB = globalThis.indexedDB,
  storage = globalThis.navigator?.storage ?? null,
  logger = console,
  publishToPerfCounters = true,
} = {}) {
  const effective = config ?? DEFAULT_DERIVED_CACHE_CONFIG;
  const metrics = new DerivedCacheMetrics({ publishToPerfCounters });

  if (!effective.enabled) {
    return new DerivedCache({
      enabled: false,
      metrics,
      logger,
    });
  }

  const memoryStore = new MemoryDerivedCache({
    maxBytes: effective.memory?.maxBytes ?? DEFAULT_DERIVED_CACHE_CONFIG.memory.maxBytes,
  });

  const persistentConfig = effective.persistent ?? DEFAULT_DERIVED_CACHE_CONFIG.persistent;
  const persistentStore = persistentConfig.enabled && persistentConfig.backend === 'indexeddb' && indexedDB
    ? new IndexedDbDerivedCacheStore({
      indexedDB,
      storage,
      maxBytes: persistentConfig.maxBytes ?? DEFAULT_DERIVED_CACHE_CONFIG.persistent.maxBytes,
      highWatermark: persistentConfig.highWatermark ?? DEFAULT_DERIVED_CACHE_CONFIG.persistent.highWatermark,
      lowWatermark: persistentConfig.lowWatermark ?? DEFAULT_DERIVED_CACHE_CONFIG.persistent.lowWatermark,
    })
    : null;

  return new DerivedCache({
    enabled: true,
    memoryStore,
    persistentStore,
    metrics,
    logger,
    maxRecordBytes: effective.records?.maxBytes ?? DEFAULT_DERIVED_CACHE_CONFIG.records.maxBytes,
    compression: effective.records?.compression ?? DEFAULT_DERIVED_CACHE_CONFIG.records.compression,
    minGenerateMs: effective.admission?.minGenerateMs ?? DEFAULT_DERIVED_CACHE_CONFIG.admission.minGenerateMs,
    maxWriteToGenerateRatio: effective.admission?.maxWriteToGenerateRatio
      ?? DEFAULT_DERIVED_CACHE_CONFIG.admission.maxWriteToGenerateRatio,
    maxWriteCostMs: effective.admission?.maxWriteCostMs
      ?? DEFAULT_DERIVED_CACHE_CONFIG.admission.maxWriteCostMs,
    readConcurrency: effective.concurrency?.reads ?? DEFAULT_DERIVED_CACHE_CONFIG.concurrency.reads,
    writeConcurrency: effective.concurrency?.writes ?? DEFAULT_DERIVED_CACHE_CONFIG.concurrency.writes,
    maxPendingWrites: effective.concurrency?.maxPendingWrites
      ?? DEFAULT_DERIVED_CACHE_CONFIG.concurrency.maxPendingWrites,
    maxQueuedWriteBytes: effective.concurrency?.maxQueuedWriteBytes
      ?? DEFAULT_DERIVED_CACHE_CONFIG.concurrency.maxQueuedWriteBytes,
  });
}
