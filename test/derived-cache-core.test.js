import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ARTIFACT_TYPE,
  CACHE_DOMAINS,
  CACHE_SCHEMA,
  createDerivedCacheKey,
  serializeCanonicalRecipe,
} from '../src/cache/DerivedCacheKey.js';
import {
  RECORD_CODEC_GZIP,
  RECORD_CODEC_RAW,
  RECORD_HEADER_BYTES,
  decodeDerivedRecord,
  encodeDerivedRecord,
} from '../src/cache/DerivedCacheRecord.js';
import {
  CacheCorruptionError,
  CacheQuotaError,
  CacheVersionError,
} from '../src/cache/DerivedCacheErrors.js';
import { MemoryDerivedCache } from '../src/cache/MemoryDerivedCache.js';
import { IndexedDbDerivedCacheStore } from '../src/cache/IndexedDbDerivedCacheStore.js';
import { DerivedCache } from '../src/cache/DerivedCache.js';
import {
  DerivedCacheMetrics,
  PERF_COUNTER_DDC_CORRUPT_DISCARDS,
  PERF_COUNTER_DDC_PERSISTENT_HITS,
  PERF_COUNTER_DDC_QUOTA_SKIPS,
} from '../src/cache/DerivedCacheMetrics.js';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';
import { validateDerivedCacheConfig } from '../src/config/validateDerivedCacheConfig.js';
import { settle, waitFor } from './helpers/async.js';

function createFakeIndexedDb({ failQuotaOnPut = false } = {}) {
  const stores = new Map();
  let lastDurability = null;
  let lastGetMode = null;
  let blobPuts = 0;

  function ensureStore(dbName, storeName) {
    let dbStores = stores.get(dbName);
    if (!dbStores) {
      dbStores = new Map();
      stores.set(dbName, dbStores);
    }
    let map = dbStores.get(storeName);
    if (!map) {
      map = new Map();
      dbStores.set(storeName, map);
    }
    return map;
  }

  return {
    getLastDurability: () => lastDurability,
    getLastGetMode: () => lastGetMode,
    getBlobPutCount: () => blobPuts,
    getRawStore: (dbName, storeName) => ensureStore(dbName, storeName),
    open(dbName) {
      const request = {};
      queueMicrotask(() => {
        const db = {
          objectStoreNames: {
            contains: (name) => stores.get(dbName)?.has(name) ?? false,
          },
          createObjectStore: (name) => {
            ensureStore(dbName, name);
            return { createIndex: () => {} };
          },
          deleteObjectStore: (name) => {
            stores.get(dbName)?.delete(name);
          },
          close: () => {},
          transaction: (_storeNames, mode, options) => {
            lastDurability = options?.durability ?? null;
            if (mode === 'readonly') lastGetMode = mode;
            const tx = {
              error: null,
              oncomplete: null,
              onabort: null,
              onerror: null,
              aborted: false,
              abort() {
                this.aborted = true;
                queueMicrotask(() => this.onabort?.());
              },
              objectStore(storeName) {
                const map = ensureStore(dbName, storeName);
                return {
                  get(key) {
                    const req = {};
                    queueMicrotask(() => {
                      req.result = map.get(key);
                      req.onsuccess?.();
                    });
                    return req;
                  },
                  put(value) {
                    if (failQuotaOnPut) {
                      const err = new Error('Quota exceeded');
                      err.name = 'QuotaExceededError';
                      tx.error = err;
                      tx.aborted = true;
                      queueMicrotask(() => tx.onerror?.());
                      return {};
                    }
                    if (storeName === 'blobs') blobPuts += 1;
                    map.set(value.key, value);
                    return {};
                  },
                  delete(key) {
                    map.delete(key);
                    return {};
                  },
                  clear() {
                    map.clear();
                    return {};
                  },
                  getAllKeys() {
                    const req = {};
                    queueMicrotask(() => { req.result = [...map.keys()]; req.onsuccess?.(); });
                    return req;
                  },
                  index(indexName) {
                    return {
                      openCursor() {
                        const req = {};
                        const ordered = [...map.values()].sort(
                          (a, b) => (a[indexName] ?? 0) - (b[indexName] ?? 0),
                        );
                        let cursorIndex = 0;
                        const advance = () => {
                          queueMicrotask(() => {
                            if (cursorIndex < ordered.length) {
                              const current = ordered[cursorIndex];
                              cursorIndex += 1;
                              req.result = {
                                value: current,
                                continue: advance,
                              };
                            } else {
                              req.result = null;
                            }
                            req.onsuccess?.();
                          });
                        };
                        advance();
                        return req;
                      },
                    };
                  },
                };
              },
            };
            // Complete transaction after microtasks drain.
            setTimeout(() => {
              if (!tx.aborted) tx.oncomplete?.();
            }, 0);
            return tx;
          },
        };
        request.result = db;
        request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  };
}

const simpleBinaryCodec = {
  artifactType: ARTIFACT_TYPE.TERRAIN_PAGE,
  estimateBytes: (val) => val.byteLength,
  encode: (val) => val,
  decode: (payload) => new Uint8Array(payload),
};

test('DerivedCacheKey canonicalizes object keys, floats, and signed zero deterministically', async () => {
  const k1 = await createDerivedCacheKey({
    domain: CACHE_DOMAINS.TERRAIN_PAGE,
    schema: CACHE_SCHEMA.TERRAIN_PAGE,
    b: 1.5,
    a: -0,
    nested: { z: 2, y: 1 },
    optional: undefined,
  });
  const k2 = await createDerivedCacheKey({
    nested: { y: 1, z: 2 },
    a: 0,
    b: 1.5,
    schema: CACHE_SCHEMA.TERRAIN_PAGE,
    domain: CACHE_DOMAINS.TERRAIN_PAGE,
  });
  assert.equal(k1.id, k2.id);
  assert.equal(k1.hashHex, k2.hashHex);
  assert.match(k1.id, /^ddc\/drusniel\.terrain-page\/v1\/[0-9a-f]{64}$/);

  const bumped = await createDerivedCacheKey({
    domain: CACHE_DOMAINS.TERRAIN_PAGE,
    schema: CACHE_SCHEMA.TERRAIN_PAGE + 1,
    b: 1.5,
    a: 0,
    nested: { y: 1, z: 2 },
  });
  assert.notEqual(k1.id, bumped.id);

  assert.throws(() => serializeCanonicalRecipe({ bad: Number.NaN }), /non-finite/i);
});

test('DerivedCacheRecord detects corruption in magic, length, version, recipeHash, and payload checksum', async () => {
  const key = await createDerivedCacheKey({
    domain: CACHE_DOMAINS.TERRAIN_PAGE,
    schema: 1,
    chunk: [0, 0],
  });
  const payload = new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80]);
  const encoded = await encodeDerivedRecord({
    artifactType: ARTIFACT_TYPE.TERRAIN_PAGE,
    generatorSchema: 1,
    recipeHashBytes: key.hashBytes,
    payload,
  });
  assert.equal(encoded.byteLength, RECORD_HEADER_BYTES + payload.byteLength);

  const decoded = await decodeDerivedRecord(encoded, {
    expectedRecipeHashBytes: key.hashBytes,
    expectedArtifactType: ARTIFACT_TYPE.TERRAIN_PAGE,
    expectedSchema: 1,
  });
  assert.deepEqual([...decoded.payload], [...payload]);

  // 1. Corrupt magic
  const badMagic = encoded.slice();
  badMagic[0] ^= 0xff;
  await assert.rejects(() => decodeDerivedRecord(badMagic), CacheCorruptionError);

  // 2. Corrupt envelope version
  const badVer = encoded.slice();
  new DataView(badVer.buffer).setUint16(8, 99, true);
  await assert.rejects(() => decodeDerivedRecord(badVer), CacheVersionError);

  // 3. Corrupt schema mismatch
  await assert.rejects(
    () => decodeDerivedRecord(encoded, { expectedSchema: 2 }),
    CacheVersionError,
  );

  // 4. Corrupt recipe hash
  const badRecipe = encoded.slice();
  badRecipe[40] ^= 0x01;
  await assert.rejects(
    () => decodeDerivedRecord(badRecipe, { expectedRecipeHashBytes: key.hashBytes }),
    CacheCorruptionError,
  );

  // 5. Corrupt payload byte (SHA-256 checksum failure)
  const badPayload = encoded.slice();
  badPayload[RECORD_HEADER_BYTES + 2] ^= 0x01;
  await assert.rejects(
    () => decodeDerivedRecord(badPayload, { expectedRecipeHashBytes: key.hashBytes }),
    CacheCorruptionError,
  );

  // 6. Truncated record
  await assert.rejects(
    () => decodeDerivedRecord(encoded.subarray(0, RECORD_HEADER_BYTES + 2)),
    CacheCorruptionError,
  );

  // 7. Unknown codec version
  const badCodec = encoded.slice();
  badCodec[12] = 7;
  await assert.rejects(() => decodeDerivedRecord(badCodec), CacheVersionError);
});

test('MemoryDerivedCache enforces byte budget with LRU promotion and eviction', () => {
  const mem = new MemoryDerivedCache({ maxBytes: 100 });
  mem.put('a', { id: 'a' }, 40);
  mem.put('b', { id: 'b' }, 40);
  // Touch 'a' so 'b' becomes LRU.
  assert.deepEqual(mem.get('a'), { id: 'a' });
  mem.put('c', { id: 'c' }, 40);

  assert.equal(mem.get('b'), null);
  assert.deepEqual(mem.get('a'), { id: 'a' });
  assert.deepEqual(mem.get('c'), { id: 'c' });
  assert.equal(mem.getStats().usedBytes, 80);
  assert.equal(mem.getStats().evictedCount, 1);
});

test('IndexedDbDerivedCacheStore uses relaxed durability, watermark byte eviction, and classifies quota errors', async () => {
  const fakeIdb = createFakeIndexedDb();
  const store = new IndexedDbDerivedCacheStore({
    indexedDB: fakeIdb,
    databaseName: 'test-ddc-evict',
    maxBytes: 100,
    highWatermark: 0.9,
    lowWatermark: 0.5,
  });

  await store.put('k1', new Uint8Array(40), { domain: CACHE_DOMAINS.TERRAIN_PAGE, generateMs: 5 });
  await new Promise((r) => setTimeout(r, 5));
  await store.put('k2', new Uint8Array(40), { domain: CACHE_DOMAINS.TERRAIN_PAGE, generateMs: 5 });
  await new Promise((r) => setTimeout(r, 5));
  // 40 + 40 + 30 = 110 > 90 (highWatermark) -> evicts oldest until <= 50 (lowWatermark).
  const res = await store.put('k3', new Uint8Array(30), { domain: CACHE_DOMAINS.TERRAIN_PAGE, generateMs: 5 });

  assert.equal(fakeIdb.getLastDurability(), 'relaxed');
  assert.equal(res.stored, true);
  assert.ok(res.evictedCount >= 1);
  assert.equal(await store.get('k1'), null);
  const blobPutsBeforeRead = fakeIdb.getBlobPutCount();
  assert.ok(await store.get('k3'));
  // Reading an entry must use readonly mode and never rewrite the binary blob.
  assert.equal(fakeIdb.getLastGetMode(), 'readonly');
  assert.equal(fakeIdb.getBlobPutCount(), blobPutsBeforeRead);
  store.dispose();

  // Quota error classification
  const quotaIdb = createFakeIndexedDb({ failQuotaOnPut: true });
  const quotaStore = new IndexedDbDerivedCacheStore({
    indexedDB: quotaIdb,
    databaseName: 'test-ddc-quota',
    maxBytes: 1024,
  });
  await assert.rejects(
    () => quotaStore.put('q1', new Uint8Array(16)),
    CacheQuotaError,
  );
  quotaStore.dispose();
});

test('IndexedDbDerivedCacheStore counts writes from other tabs against the shared byte budget', async () => {
  const fakeIdb = createFakeIndexedDb();
  const options = { indexedDB: fakeIdb, databaseName: 'test-ddc-tabs', maxBytes: 100, highWatermark: 0.9, lowWatermark: 0.5 };
  const tabA = new IndexedDbDerivedCacheStore(options);
  const tabB = new IndexedDbDerivedCacheStore(options);
  const tick = () => new Promise((r) => setTimeout(r, 5));

  await tabA.put('a1', new Uint8Array(40));
  await tick();
  await tabB.put('b1', new Uint8Array(40));
  await tick();
  // Tab A alone has seen 40 bytes; with B's write the database holds 110 > 90.
  const res = await tabA.put('a2', new Uint8Array(30));
  assert.ok(res.evictedCount >= 1);
  assert.ok(res.totalBytes <= 50);
  assert.equal(await tabA.get('a1'), null);

  await tabB.delete('a2');
  assert.equal(tabB.getStats().estimatedBytes, res.totalBytes - 30);
  tabA.dispose();
  tabB.dispose();
});

test('DerivedCache handles corruption quarantine, quota fallback, single-flight, and PerfCounters', async () => {
  PerfCounters.reset();
  const fakeIdb = createFakeIndexedDb();
  const persistentStore = new IndexedDbDerivedCacheStore({
    indexedDB: fakeIdb,
    databaseName: 'test-ddc-orchestrator',
    maxBytes: 1024 * 1024,
  });
  const memoryStore = new MemoryDerivedCache({ maxBytes: 1024 * 1024 });
  const metrics = new DerivedCacheMetrics({ publishToPerfCounters: true });
  const silentLogger = { warn: () => {} };

  const cache = new DerivedCache({
    memoryStore,
    persistentStore,
    metrics,
    logger: silentLogger,
    minGenerateMs: 0,
  });

  const key = await createDerivedCacheKey({
    domain: CACHE_DOMAINS.TERRAIN_PAGE,
    schema: 1,
    chunk: [3, -2],
  });
  const value = new Uint8Array([1, 2, 3, 4, 5]);

  // Single-flight coalescing
  let factoryCalls = 0;
  const [r1, r2] = await Promise.all([
    cache.getOrCreate(key, simpleBinaryCodec, async () => {
      factoryCalls += 1;
      await new Promise((r) => setTimeout(r, 10));
      return value;
    }),
    cache.getOrCreate(key, simpleBinaryCodec, async () => {
      factoryCalls += 1;
      return value;
    }),
  ]);
  assert.equal(factoryCalls, 1);
  assert.deepEqual([...r1.value], [...value]);
  assert.deepEqual([...r2.value], [...value]);
  await cache.flushWrites();

  // Clear L1 memory to verify L2 persistent hit + promotion
  memoryStore.clear();
  const hit = await cache.get(key, simpleBinaryCodec);
  assert.deepEqual([...hit], [...value]);
  assert.equal(PerfCounters.get(PERF_COUNTER_DDC_PERSISTENT_HITS), 1);

  // Corrupt the persistent blob directly, clear L1, verify quarantine/delete -> miss
  const rawBlobStore = fakeIdb.getRawStore('test-ddc-orchestrator', 'blobs');
  const rawMetaStore = fakeIdb.getRawStore('test-ddc-orchestrator', 'meta');
  const rawEntry = rawBlobStore.get(key.id);
  rawEntry.bytes[RECORD_HEADER_BYTES] ^= 0xff;
  memoryStore.clear();

  const afterCorrupt = await cache.get(key, simpleBinaryCodec);
  assert.equal(afterCorrupt, null);
  assert.equal(rawBlobStore.has(key.id), false);
  assert.equal(rawMetaStore.has(key.id), false);
  assert.equal(PerfCounters.get(PERF_COUNTER_DDC_CORRUPT_DISCARDS), 1);
  cache.dispose();

  // Quota error degrades cleanly to memory-only without throwing
  const quotaStore = new IndexedDbDerivedCacheStore({
    indexedDB: createFakeIndexedDb({ failQuotaOnPut: true }),
    databaseName: 'test-ddc-quota-orch',
    maxBytes: 1024 * 1024,
  });
  const quotaCache = new DerivedCache({
    memoryStore: new MemoryDerivedCache({ maxBytes: 1024 }),
    persistentStore: quotaStore,
    metrics: new DerivedCacheMetrics({ publishToPerfCounters: true }),
    logger: silentLogger,
  });
  const stored = await quotaCache.put(key, value, simpleBinaryCodec, { generateMs: 10 });
  assert.equal(stored, false);
  assert.equal(PerfCounters.get(PERF_COUNTER_DDC_QUOTA_SKIPS), 1);
  // Still available from memory LRU!
  assert.deepEqual([...(await quotaCache.get(key, simpleBinaryCodec))], [...value]);
  quotaCache.dispose();
});

test('validateDerivedCacheConfig accepts valid defaults and rejects malformed watermarks/backends', () => {
  assert.doesNotThrow(() => validateDerivedCacheConfig(undefined));
  assert.doesNotThrow(() => validateDerivedCacheConfig({
    enabled: true,
    memory: { maxBytes: 64 * 1024 * 1024 },
    persistent: {
      enabled: true,
      backend: 'indexeddb',
      maxBytes: 256 * 1024 * 1024,
      highWatermark: 0.9,
      lowWatermark: 0.75,
    },
    admission: { minGenerateMs: 1.5, maxWriteToGenerateRatio: 0.75 },
    records: { maxBytes: 16 * 1024 * 1024 },
    integrity: { hash: 'sha256' },
    concurrency: { reads: 4, writes: 1 },
  }));

  assert.throws(() => validateDerivedCacheConfig({
    enabled: true,
    persistent: { enabled: true, backend: 'opfs', maxBytes: 1024 },
  }), /backend/);

  assert.throws(() => validateDerivedCacheConfig({
    enabled: true,
    persistent: { enabled: true, backend: 'indexeddb', maxBytes: 1024, highWatermark: 0.7, lowWatermark: 0.8 },
  }), /lowWatermark/);
});

test('DerivedCache enforces write backpressure, deduplication, clear(), and reports p50/p95/p99 + netSavedMs', async () => {
  let releaseWrite;
  let persistentPutCalls = 0;
  const slowStore = {
    async get() { return null; },
    async put() {
      persistentPutCalls += 1;
      await new Promise((resolve) => { releaseWrite = resolve; });
      return { stored: true, evictedBytes: 0, evictedCount: 0 };
    },
    async delete() {},
    async clear() {},
    dispose() {},
  };

  const metrics = new DerivedCacheMetrics({ publishToPerfCounters: false });
  const cache = new DerivedCache({
    memoryStore: new MemoryDerivedCache({ maxBytes: 1024 * 1024 }),
    persistentStore: slowStore,
    metrics,
    logger: { warn: () => {} },
    maxPendingWrites: 1,
    minGenerateMs: 0,
  });

  const k1 = await createDerivedCacheKey({ domain: CACHE_DOMAINS.TERRAIN_PAGE, schema: 1, chunk: [0, 0] });
  const k2 = await createDerivedCacheKey({ domain: CACHE_DOMAINS.TERRAIN_PAGE, schema: 1, chunk: [1, 0] });
  const bytes = new Uint8Array([1, 2, 3, 4]);

  const p1 = cache.putAsync(k1, bytes, simpleBinaryCodec, { generateMs: 12 });
  // Duplicate key write while k1 is already pending is deduplicated.
  const dup = await cache.putAsync(k1, bytes, simpleBinaryCodec, { generateMs: 12 });
  assert.equal(dup, false);
  // Second distinct key hits maxPendingWrites=1 backpressure (L1 still populated!).
  const dropped = await cache.putAsync(k2, bytes, simpleBinaryCodec, { generateMs: 12 });
  assert.equal(dropped, false);
  assert.equal(metrics.snapshot().totals.writeBackpressureDrops, 1);
  assert.deepEqual([...(await cache.get(k2, simpleBinaryCodec))], [...bytes]);

  // Wait for encode + writeGate entry, then release slowStore.put.
  await waitFor(() => persistentPutCalls === 1, { label: 'persistent write to start' });
  releaseWrite?.();
  assert.equal(await p1, true);
  assert.equal(persistentPutCalls, 1);

  const snap = cache.getStats().metrics;
  assert.equal(snap.latenciesMs.write.count, 1);
  assert.equal(typeof snap.latenciesMs.write.p95, 'number');
  assert.equal(typeof snap.totals.netSavedMs, 'number');

  await cache.clear();
  assert.equal(await cache.get(k2, simpleBinaryCodec), null);
  cache.dispose();
});

test('DerivedCacheRecord supports native gzip compression with bomb protection and verifyDeterminism()', async () => {
  const key = await createDerivedCacheKey({
    domain: CACHE_DOMAINS.TERRAIN_PAGE,
    schema: 1,
    chunk: [7, 8],
  });
  // Repetitive terrain-like payload (~32 KB) compresses well with gzip.
  const rawPayload = new Uint8Array(32 * 1024);
  for (let i = 0; i < rawPayload.length; i += 1) {
    rawPayload[i] = (i % 16) === 0 ? 42 : 0;
  }

  const compressedRecord = await encodeDerivedRecord({
    artifactType: ARTIFACT_TYPE.TERRAIN_PAGE,
    compression: 'auto',
    generatorSchema: 1,
    recipeHashBytes: key.hashBytes,
    payload: rawPayload,
  });
  assert.equal(compressedRecord[12], RECORD_CODEC_GZIP);
  assert.ok(compressedRecord.byteLength < rawPayload.byteLength * 0.25);

  const decoded = await decodeDerivedRecord(compressedRecord, {
    expectedRecipeHashBytes: key.hashBytes,
    expectedArtifactType: ARTIFACT_TYPE.TERRAIN_PAGE,
    expectedSchema: 1,
  });
  assert.equal(decoded.codec, RECORD_CODEC_GZIP);
  assert.deepEqual([...decoded.payload], [...rawPayload]);

  // Decompression bomb guard: reject if decompressed payload exceeds maxRecordBytes.
  await assert.rejects(
    () => decodeDerivedRecord(compressedRecord, {
      expectedRecipeHashBytes: key.hashBytes,
      maxRecordBytes: 4096,
    }),
    CacheCorruptionError,
  );

  // Raw mode stays uncompressed.
  const rawRecord = await encodeDerivedRecord({
    artifactType: ARTIFACT_TYPE.TERRAIN_PAGE,
    compression: 'none',
    generatorSchema: 1,
    recipeHashBytes: key.hashBytes,
    payload: rawPayload,
  });
  assert.equal(rawRecord[12], RECORD_CODEC_RAW);

  // verifyDeterminism detects identical vs diverging outputs.
  const metrics = new DerivedCacheMetrics({ publishToPerfCounters: false });
  const cache = new DerivedCache({ metrics, logger: { warn: () => {} } });
  assert.equal(await cache.verifyDeterminism(key, simpleBinaryCodec, rawPayload, rawPayload.slice()), true);
  const altered = rawPayload.slice();
  altered[100] ^= 0x01;
  assert.equal(await cache.verifyDeterminism(key, simpleBinaryCodec, rawPayload, altered), false);
  assert.equal(metrics.snapshot().totals.determinismMismatches, 1);
  cache.dispose();
});

test('MemoryDerivedCache clones entries on insert and retrieval to prevent aliasing', () => {
  const mem = new MemoryDerivedCache({ maxBytes: 1024 });
  const original = { heights: new Float32Array([1, 2, 3]), meta: { flag: true } };
  mem.put('page', original, 64);

  // Mutating original after put must not affect cached copy.
  original.heights[0] = 999;
  original.meta.flag = false;

  const firstRead = mem.get('page');
  assert.notEqual(firstRead, original);
  assert.equal(firstRead.heights[0], 1);
  assert.equal(firstRead.meta.flag, true);

  // Mutating retrieved copy must not affect subsequent reads.
  firstRead.heights[1] = 888;
  const secondRead = mem.get('page');
  assert.notEqual(secondRead, firstRead);
  assert.equal(secondRead.heights[1], 2);
});

test('DerivedCache prevents in-flight writes from repopulating after clear() and rolls back aborted IDB accounting', async () => {
  const quotaStore = new IndexedDbDerivedCacheStore({
    indexedDB: createFakeIndexedDb({ failQuotaOnPut: true }),
    databaseName: 'test-ddc-abort-acct',
    maxBytes: 1024,
  });
  await assert.rejects(() => quotaStore.put('q1', new Uint8Array(64)), CacheQuotaError);
  assert.equal(quotaStore.getStats().estimatedBytes, 0);
  quotaStore.dispose();

  let releaseWrite;
  let storeEpoch = 0;
  const backing = new Map();
  const slowStore = {
    async get(key) {
      return backing.get(key) ?? null;
    },
    async put(key, bytes) {
      const writeEpoch = storeEpoch;
      await new Promise((resolve) => { releaseWrite = resolve; });
      if (writeEpoch !== storeEpoch) {
        return { stored: false, evictedBytes: 0, evictedCount: 0 };
      }
      backing.set(key, { bytes: bytes.slice(), byteLength: bytes.byteLength, generateMs: 5, hitCount: 1 });
      return { stored: true, evictedBytes: 0, evictedCount: 0 };
    },
    async delete(key) { backing.delete(key); },
    async clear() {
      storeEpoch += 1;
      backing.clear();
    },
    dispose() {},
  };

  const cache = new DerivedCache({
    memoryStore: new MemoryDerivedCache({ maxBytes: 1024 * 1024 }),
    persistentStore: slowStore,
    logger: { warn: () => {} },
    minGenerateMs: 0,
  });
  const key = await createDerivedCacheKey({ domain: CACHE_DOMAINS.TERRAIN_PAGE, schema: 1, chunk: [7, 7] });
  const pendingWrite = cache.putAsync(key, new Uint8Array([1, 2, 3]), simpleBinaryCodec, { generateMs: 10 });
  await waitFor(() => releaseWrite, { label: 'in-flight write to reach the store' });
  await cache.clear();
  releaseWrite?.();
  assert.equal(await pendingWrite, false);
  assert.equal(await cache.get(key, simpleBinaryCodec), null);
  cache.dispose();
});

test('DerivedCache uses actual measured write costs for admission', async () => {
  let persistentWrites = 0;
  const slowWriteStore = {
    async get() { return null; },
    async put() {
      persistentWrites += 1;
      await new Promise((r) => setTimeout(r, 25));
      return { stored: true, evictedBytes: 0, evictedCount: 0 };
    },
    async delete() {},
    async clear() {},
    dispose() {},
  };

  const cache = new DerivedCache({
    memoryStore: new MemoryDerivedCache({ maxBytes: 1024 * 1024 }),
    persistentStore: slowWriteStore,
    logger: { warn: () => {} },
    minGenerateMs: 0,
    maxWriteCostMs: 10,
    maxWriteToGenerateRatio: Infinity,
  });

  const k1 = await createDerivedCacheKey({ domain: CACHE_DOMAINS.TERRAIN_PAGE, schema: 1, chunk: [0, 1] });
  const k2 = await createDerivedCacheKey({ domain: CACHE_DOMAINS.TERRAIN_PAGE, schema: 1, chunk: [0, 2] });
  const payload = new Uint8Array([1, 2, 3, 4]);

  assert.equal(await cache.put(k1, payload, simpleBinaryCodec, { generateMs: 50 }), true);
  // Observed write cost (~25ms) exceeded maxWriteCostMs (10ms), so subsequent write is skipped.
  assert.equal(await cache.put(k2, payload, simpleBinaryCodec, { generateMs: 50 }), false);
  assert.equal(persistentWrites, 1);
  cache.dispose();
});

const terrainKey = (x, z = 0) => createDerivedCacheKey({ domain: CACHE_DOMAINS.TERRAIN_PAGE, schema: 1, chunk: [x, z] });
const binaryStore = (put, extra = {}) => ({ async get() { return null; }, put, async delete() {}, async clear() {}, dispose() {}, ...extra });
const stored = { stored: true, evictedBytes: 0, evictedCount: 0 };

test('time queued behind other writes is not a write cost', async (t) => {
  let clock = 0, queued = null;
  t.mock.method(performance, 'now', () => clock);
  const cache = new DerivedCache({
    persistentStore: binaryStore(async () => {
      // Encoding is a cost of its own, so the clock stands still until all six are encoded.
      await (queued ??= waitFor(() => cache.writeGate.waiters.length === 5, { label: 'the other writes to queue' }));
      await settle();
      clock += 30;
      return stored;
    }),
    logger: { warn() {} }, maxWriteCostMs: 1000,
  });
  const keys = await Promise.all([1, 2, 3, 4, 5, 6].map(x => terrainKey(x)));
  const results = await Promise.all(keys.map(key => cache.putAsync(key, new Uint8Array(4), simpleBinaryCodec, { generateMs: 50 })));
  assert.deepEqual(results, Array(6).fill(true));
  // Six 30 ms writes on one writer: counting the queue would average well above 30 ms.
  assert.ok(Math.abs(cache.observedWriteCostMs.get(CACHE_DOMAINS.TERRAIN_PAGE) - 30) < 1e-6);
  cache.dispose();
});

test('a domain stopped by its write cost retries later and recovers', async () => {
  let clock = 0, delay = 25;
  const cache = new DerivedCache({
    persistentStore: binaryStore(async () => { await new Promise(r => setTimeout(r, delay)); return stored; }),
    logger: { warn() {} }, maxWriteCostMs: 15, now: () => clock,
  });
  const put = async x => cache.put(await terrainKey(x), new Uint8Array(4), simpleBinaryCodec, { generateMs: 5000 });
  assert.equal(await put(1), true);
  assert.equal(await put(2), false, 'one slow write stops the domain');
  delay = 0;
  clock = 9_999;
  assert.equal(await put(3), false);
  clock = 10_000;
  assert.equal(await put(4), true, 'one retry after the cooldown');
  cache.observedWriteCostMs.set(CACHE_DOMAINS.TERRAIN_PAGE, 1);
  assert.equal(await put(5), true);
  cache.dispose();
});

test('a load keeps its results despite cost, speculation and the gameplay write queue', async () => {
  let writes = 0;
  const cache = new DerivedCache({
    persistentStore: binaryStore(async () => { writes += 1; return stored; }),
    logger: { warn() {} }, maxWriteCostMs: 10, maxPendingWrites: 1,
  });
  cache.observedWriteCostMs.set(CACHE_DOMAINS.TERRAIN_PAGE, 500);
  const keys = await Promise.all([1, 2, 3, 4].map(x => terrainKey(x)));
  const putAll = () => Promise.all(keys.map(key => cache.putAsync(key, new Uint8Array(4), simpleBinaryCodec, { generateMs: 5, speculative: true })));
  assert.deepEqual(await putAll(), Array(4).fill(false));
  cache.setLoading(true);
  assert.deepEqual(await putAll(), Array(4).fill(true));
  assert.equal(writes, 4);
  assert.equal(cache.observedWriteCostMs.get(CACHE_DOMAINS.TERRAIN_PAGE), 500, 'a loading write is not evidence about play');
  cache.setLoading(false);
  assert.deepEqual(await putAll(), Array(4).fill(false));
  cache.dispose();
});

test('a known miss never reads the database, and the key list follows writes, deletes and eviction', async () => {
  const indexedDB = createFakeIndexedDb();
  const options = { indexedDB, databaseName: 'test-ddc-index', maxBytes: 100_000 };
  const first = new IndexedDbDerivedCacheStore(options);
  await first.put('old', new Uint8Array(8));
  first.dispose();

  const store = new IndexedDbDerivedCacheStore(options);
  assert.equal(store.mayHave('absent'), true, 'unknown until the list is read');
  await store.whenIndexed();
  assert.equal(store.mayHave('old'), true);
  assert.equal(store.mayHave('absent'), false);
  await store.put('new', new Uint8Array(8));
  assert.equal(store.mayHave('new'), true);
  await store.delete('old');
  assert.equal(store.mayHave('old'), false);

  let reads = 0;
  const read = store.get.bind(store);
  store.get = key => { reads += 1; return read(key); };
  const cache = new DerivedCache({ persistentStore: store, logger: { warn() {} } });
  const key = await terrainKey(1);
  assert.equal(await cache.get(key, simpleBinaryCodec), null);
  assert.equal(reads, 0);
  assert.equal(await cache.put(key, new Uint8Array([7]), simpleBinaryCodec, { generateMs: 5 }), true);
  assert.deepEqual([...await cache.get(key, simpleBinaryCodec)], [7]);
  assert.equal(reads, 1);
  await store.clear();
  assert.equal(store.mayHave('new'), false);
  cache.dispose();
});

test('a database that cannot list its keys still answers lookups', async () => {
  const cache = new DerivedCache({ logger: { warn() {} },
    persistentStore: new IndexedDbDerivedCacheStore({ indexedDB: { open() { throw new Error('denied'); } } }) });
  assert.equal(await cache.get(await terrainKey(1), simpleBinaryCodec), null);
  cache.dispose();
});
