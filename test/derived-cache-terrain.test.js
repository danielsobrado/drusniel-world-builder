import test from 'node:test';
import assert from 'node:assert/strict';

import { DerivedCache } from '../src/cache/DerivedCache.js';
import { DerivedCacheMetrics } from '../src/cache/DerivedCacheMetrics.js';
import { MemoryDerivedCache } from '../src/cache/MemoryDerivedCache.js';
import { TerrainPageCodec } from '../src/cache/TerrainPageCodec.js';
import { createTerrainPageCacheKey, fingerprintBaseTerrain } from '../src/cache/TerrainPageRecipe.js';
import { PlacementChunkCodec } from '../src/cache/PlacementChunkCodec.js';
import { createPlacementChunkCacheKey } from '../src/cache/PlacementChunkRecipe.js';
import { CacheCorruptionError } from '../src/cache/DerivedCacheErrors.js';
import { generateBaseWorldChunk } from '../src/editor/world/generateWorldChunk.js';
import { generatePreparedPlacementChunk } from '../src/editor/world/PreparedPlacementChunk.js';
import { packSampleTable } from '../src/editor/world/PreparedSampleTable.js';
import { createWorldGenerator } from '../src/editor/world/WorldGeneratorFactory.js';
import { WorkerBackedWorldStore } from '../src/editor/world/WorkerBackedWorldStore.js';
import { PreparedPlacementStore } from '../src/editor/world/PreparedPlacementStore.js';
import { createSurfaceMaskConfig } from '../src/editor/world/ChunkRenderPixels.js';

function createInMemoryPersistentStore() {
  const map = new Map();
  return {
    map,
    async get(key) {
      const entry = map.get(key);
      if (!entry) return null;
      return {
        bytes: entry.bytes.slice(),
        byteLength: entry.bytes.byteLength,
        generateMs: entry.generateMs,
        hitCount: 1,
      };
    },
    async put(key, bytes, meta = {}) {
      map.set(key, { bytes: bytes.slice(), generateMs: meta.generateMs ?? 0 });
      return { stored: true, evictedBytes: 0, evictedCount: 0 };
    },
    async delete(key) {
      map.delete(key);
    },
    async clear() {
      map.clear();
    },
    dispose() {},
  };
}

function createTestGenerator() {
  return createWorldGenerator({
    seed: 918273,
    version: 1,
    heightScale: 24,
    seaLevel: -1.5,
  });
}

test('TerrainPageCodec round-trips a real generated terrain page bit-for-bit and rejects corrupt payloads', () => {
  const generator = createTestGenerator();
  const surfaceMaskConfig = createSurfaceMaskConfig(null);
  const page = generateBaseWorldChunk({
    chunkX: 2,
    chunkZ: -1,
    chunkSize: 16,
    worldGenerator: generator,
    surfaceMaskConfig,
  });

  const encoded = TerrainPageCodec.encode(page);
  const decoded = TerrainPageCodec.decode(encoded);

  assert.equal(decoded.key, page.key);
  assert.equal(decoded.chunkX, page.chunkX);
  assert.equal(decoded.chunkZ, page.chunkZ);
  assert.equal(decoded.originX, page.originX);
  assert.equal(decoded.originZ, page.originZ);
  assert.equal(decoded.waterFieldWidth, page.waterFieldWidth);
  assert.equal(decoded.waterFieldHeight, page.waterFieldHeight);
  assert.equal(decoded.waterFieldSurfaceOrigin, page.waterFieldSurfaceOrigin);
  assert.equal(decoded.renderPixelsDirty, false);
  assert.deepEqual([...decoded.tiles], [...page.tiles]);
  assert.deepEqual([...decoded.heights], [...page.heights]);
  assert.deepEqual([...decoded.tilePixels], [...page.tilePixels]);
  assert.deepEqual([...decoded.surfaceMaskPixels], [...page.surfaceMaskPixels]);
  assert.deepEqual([...decoded.surfaceMaskTexturePixels], [...page.surfaceMaskTexturePixels]);
  assert.deepEqual([...decoded.snowBiomeCover], [...page.snowBiomeCover]);
  assert.deepEqual([...decoded.waterFieldPixels], [...page.waterFieldPixels]);
  assert.deepEqual([...decoded.waterFlowPixels], [...page.waterFlowPixels]);
  assert.deepEqual([...decoded.waterAppearancePixels], [...page.waterAppearancePixels]);

  // Corrupt magic
  const badMagic = encoded.slice();
  badMagic[0] ^= 0x55;
  assert.throws(() => TerrainPageCodec.decode(badMagic), CacheCorruptionError);

  // NaN height injection rejected on decode
  const badHeightPage = { ...page, heights: new Float32Array(page.heights) };
  badHeightPage.heights[0] = Number.NaN;
  const encodedBadHeight = TerrainPageCodec.encode(badHeightPage);
  assert.throws(() => TerrainPageCodec.decode(encodedBadHeight), CacheCorruptionError);

  // Oversized metaLength (signed 32-bit overflow guard) rejected on decode
  const badMetaLen = encoded.slice();
  new DataView(badMetaLen.buffer).setUint32(4, 0x7ffffff8, true);
  assert.throws(() => TerrainPageCodec.decode(badMetaLen), CacheCorruptionError);

  // Empty scatter (count === 0) preserves Infinity / -Infinity bounds across JSON metadata
  const pageWithEmptyScatter = {
    ...page,
    grassScatter: {
      count: 0,
      clumpsPerCell: 2,
      minimumHeight: Number.POSITIVE_INFINITY,
      maximumHeight: Number.NEGATIVE_INFINITY,
      base: new Float32Array(0),
      parameters: new Float32Array(0),
    },
  };
  const decodedEmptyScatter = TerrainPageCodec.decode(TerrainPageCodec.encode(pageWithEmptyScatter));
  assert.equal(decodedEmptyScatter.grassScatter.count, 0);
  assert.equal(decodedEmptyScatter.grassScatter.minimumHeight, Number.POSITIVE_INFINITY);
  assert.equal(decodedEmptyScatter.grassScatter.maximumHeight, Number.NEGATIVE_INFINITY);
});

test('fingerprintBaseTerrain distinguishes Azgaar maps with different atlas field payloads', async () => {
  const mapA = {
    kind: 'azgaar-macro-v2',
    version: 2,
    atlas: {
      width: 4,
      height: 4,
      fields: {
        elevation: { encoding: 'base64-u8-v1', data: 'AAAAAAAAAAAAAAAA' },
      },
    },
  };
  const mapB = {
    kind: 'azgaar-macro-v2',
    version: 2,
    atlas: {
      width: 4,
      height: 4,
      fields: {
        elevation: { encoding: 'base64-u8-v1', data: 'AAAAAAAAAAAAAQAA' },
      },
    },
  };
  const [hashA, hashB] = await Promise.all([
    fingerprintBaseTerrain(mapA),
    fingerprintBaseTerrain(mapB),
  ]);
  assert.notEqual(hashA, hashB);

  const riverA = { ...mapA, rivers: [{ id: 1, points: [[0, 0], [10, 10]] }] };
  const riverB = { ...mapA, rivers: [{ id: 1, points: [[0, 0], [10, 12]] }] };
  assert.notEqual(
    await fingerprintBaseTerrain(riverA),
    await fingerprintBaseTerrain(riverB),
  );
});

test('WorkerBackedWorldStore serves revisit-after-eviction from persistent DDC and invalidates locally on terrain edits', async () => {
  const generator = createTestGenerator();
  const surfaceMaskConfig = createSurfaceMaskConfig(null);
  const persistentStore = createInMemoryPersistentStore();
  const memoryStore = new MemoryDerivedCache({ maxBytes: 16 * 1024 * 1024 });
  const metrics = new DerivedCacheMetrics({ publishToPerfCounters: false });
  const derivedCache = new DerivedCache({
    memoryStore,
    persistentStore,
    metrics,
    logger: { warn: () => {} },
    minGenerateMs: 0,
  });

  let workerInvocations = 0;
  const fakeWorker = {
    seaDiffractionConfig: null,
    vegetationScatterConfig: null,
    async request(chunkX, chunkZ, { terrainOverrides }) {
      workerInvocations += 1;
      return generateBaseWorldChunk({
        chunkX,
        chunkZ,
        chunkSize: 16,
        worldGenerator: generator,
        surfaceMaskConfig,
        terrainOverrides,
      });
    },
    cancel() { return false; },
    dispose() {},
  };

  const store = new WorkerBackedWorldStore({
    chunkWorker: fakeWorker,
    chunkSize: 16,
    tileSize: 2,
    cacheLimit: 4,
    generator,
    surfaceMaskConfig,
    derivedCache,
  });

  // 1. Cold start: generates (0, 0) and (5, 5)
  const coldA = await store.requestChunk(0, 0);
  const coldB = await store.requestChunk(5, 5);
  await derivedCache.flushWrites();
  assert.equal(workerInvocations, 2);
  assert.equal(persistentStore.map.size, 2);

  // 2. Evict both store CPU cache and DDC memory LRU -> revisit must hit persistent DDC without worker!
  store.cache.clear();
  memoryStore.clear();
  const warmA = await store.requestChunk(0, 0);
  assert.equal(workerInvocations, 2);
  assert.deepEqual([...warmA.heights], [...coldA.heights]);
  assert.deepEqual([...warmA.tiles], [...coldA.tiles]);
  assert.equal(metrics.snapshot().totals.persistentHits, 1);

  // 3. Local edit inside chunk (0, 0): invalidates (0, 0), leaves distant (5, 5) hot in DDC!
  store.setHeight(4, 4, 42.5);
  store.cache.clear();
  memoryStore.clear();

  const editedA = await store.requestChunk(0, 0);
  await derivedCache.flushWrites();
  assert.equal(workerInvocations, 3);
  assert.equal(editedA.heights[4 * 17 + 4], 42.5);

  const stillHotB = await store.requestChunk(5, 5);
  assert.equal(workerInvocations, 3);
  assert.deepEqual([...stillHotB.heights], [...coldB.heights]);

  // 4. Complete cache deletion: world state reconstructs identically via worker.
  await persistentStore.clear();
  memoryStore.clear();
  store.cache.clear();
  const rebuiltA = await store.requestChunk(0, 0);
  await derivedCache.flushWrites();
  assert.equal(workerInvocations, 4);
  assert.equal(rebuiltA.heights[4 * 17 + 4], 42.5);
  assert.deepEqual([...rebuiltA.heights], [...editedA.heights]);

  // 5. Speculative low-priority prefetch (priority >= 4) populates L1 memory but skips persistent disk write.
  await persistentStore.clear();
  memoryStore.clear();
  store.cache.clear();
  await store.requestChunk(9, 9, { priority: 4 });
  await derivedCache.flushWrites();
  assert.equal(persistentStore.map.size, 0);
  assert.equal(memoryStore.getStats().entries, 1);

  store.dispose();
  derivedCache.dispose();
});

test('PlacementChunkCodec and PlacementChunkRecipe round-trip PreparedPlacementChunk with packed sample tables', async () => {
  const generator = createTestGenerator();
  const samplingConfig = {
    targets: [{ label: 'road', targetTileId: 4, maxCells: 3 }],
  };
  const page = generatePreparedPlacementChunk(
    { chunkX: 1, chunkZ: -2, chunkSize: 8, placementSamplingConfig: samplingConfig },
    generator,
  );
  // Attach synthetic packed sample tables to verify columnar binary encoding.
  page.forestSamples = packSampleTable(new Map([
    ['8:-16', { density: 0.75, species: 'pine' }],
    ['9:-15', { density: 0.4, species: 'oak' }],
  ]));

  const encoded = PlacementChunkCodec.encode(page);
  const decoded = PlacementChunkCodec.decode(encoded);
  assert.equal(decoded.chunkX, page.chunkX);
  assert.equal(decoded.chunkZ, page.chunkZ);
  assert.deepEqual([...decoded.tiles], [...page.tiles]);
  assert.deepEqual([...decoded.canonicalHeights], [...page.canonicalHeights]);
  assert.deepEqual([...decoded.fields.road.distances], [...page.fields.road.distances]);
  assert.equal(decoded.forestSamples.size, 2);
  assert.deepEqual([...decoded.forestSamples.coordinates], [...page.forestSamples.coordinates]);

  const k1 = await createPlacementChunkCacheKey({
    generatorMetadata: generator.toMetadata(),
    chunkX: 1,
    chunkZ: -2,
    chunkSize: 8,
    placementSamplingConfig: samplingConfig,
  });
  const k2 = await createPlacementChunkCacheKey({
    generatorMetadata: generator.toMetadata(),
    chunkX: 1,
    chunkZ: -2,
    chunkSize: 8,
    placementSamplingConfig: { targets: [{ label: 'road', targetTileId: 4, maxCells: 4 }] },
  });
  assert.notEqual(k1.id, k2.id);

  // Equivalent override orderings must yield identical placement cache keys.
  const kOrderA = await createPlacementChunkCacheKey({
    generatorMetadata: generator.toMetadata(),
    chunkX: 1,
    chunkZ: -2,
    chunkSize: 8,
    placementSamplingConfig: {
      targets: samplingConfig.targets,
      tileOverrides: [['2:3', 4], ['1:1', 2]],
      heightOverrides: [['4:4', 5.5], ['0:1', 2.25]],
    },
  });
  const kOrderB = await createPlacementChunkCacheKey({
    generatorMetadata: generator.toMetadata(),
    chunkX: 1,
    chunkZ: -2,
    chunkSize: 8,
    placementSamplingConfig: {
      targets: samplingConfig.targets,
      tileOverrides: [['1:1', 2], ['2:3', 4]],
      heightOverrides: [['0:1', 2.25], ['4:4', 5.5]],
    },
  });
  assert.equal(kOrderA.id, kOrderB.id);
});

test('PreparedPlacementStore serves revisit-after-eviction from persistent DDC and invalidates on edits', async () => {
  const generator = createTestGenerator();
  let workerCalls = 0;
  const fakeWorker = {
    async request(chunkX, chunkZ, { placementSamplingConfig } = {}) {
      workerCalls += 1;
      return generatePreparedPlacementChunk(
        { chunkX, chunkZ, chunkSize: 8, placementSamplingConfig },
        generator,
      );
    },
  };

  const memoryStore = new MemoryDerivedCache({ maxBytes: 16 * 1024 * 1024 });
  const persistentStore = createInMemoryPersistentStore();
  const derivedCache = new DerivedCache({
    memoryStore,
    persistentStore,
    minGenerateMs: 0,
    maxWriteToGenerateRatio: Infinity,
  });

  let rev = 1;
  const revisionTracker = { signature: (x, z) => `${x}:${z}:${rev}` };
  const worldStore = {
    chunkSize: 8,
    tileSize: 2,
    generator,
    baseTerrain: null,
    derivedCache,
    chunkWorker: fakeWorker,
    tileOverrides: new Map(),
    heightOverrides: new Map(),
    revision: 1,
    installPreparedSamples() {},
  };
  const config = {
    trees: { habitat: { waterRangeMeters: 4, slopeSampleDistance: 4 } },
    rocks: { clusterSampleSpacing: 6 },
    water: { tileId: 0 },
    path: { clearCells: 0, tileId: 13 },
  };

  const placementStore = new PreparedPlacementStore({
    worldStore,
    revisionTracker,
    config,
    limit: 9,
  });
  placementStore.setWindow(0, 0, 1);

  const waitUntilReady = async (cx, cz) => {
    for (let i = 0; i < 40; i += 1) {
      placementStore.flush();
      const page = placementStore.get(cx, cz);
      if (page) return page;
      await new Promise((r) => setTimeout(r, 5));
    }
    throw new Error(`Timed out waiting for placement chunk (${cx}, ${cz})`);
  };

  // Cold miss -> worker generates and publishes to persistent DDC.
  placementStore.request(0, 0, 0);
  const first = await waitUntilReady(0, 0);
  await derivedCache.flushWrites();
  assert.equal(workerCalls, 1);
  assert.equal(persistentStore.map.size, 1);

  // Evict both L1 DDC memory and PreparedPlacementStore entries, then revisit.
  memoryStore.clear();
  placementStore.entries.clear();
  placementStore.arrayBytes = 0;
  placementStore.request(0, 0, 0);
  const revisit = await waitUntilReady(0, 0);
  assert.equal(workerCalls, 1, 'Revisit after eviction should hit persistent DDC');
  assert.deepEqual([...revisit.tiles], [...first.tiles]);
  assert.deepEqual([...revisit.canonicalHeights], [...first.canonicalHeights]);
  assert.equal(derivedCache.getStats().metrics.domains['drusniel.vegetation'].persistentHits, 1);

  // Local terrain edit bumps signature + overrides -> invalidates DDC key and regenerates.
  worldStore.tileOverrides.set('2:2', 4);
  worldStore.revision += 1;
  rev += 1;
  placementStore.request(0, 0, 0);
  await waitUntilReady(0, 0);
  await derivedCache.flushWrites();
  assert.equal(workerCalls, 2, 'Local terrain edit must invalidate placement DDC entry');

  placementStore.dispose();
  derivedCache.dispose();
});

test('TerrainPageRecipe produces identical keys for equivalent override orderings and distinct keys on edit', async () => {
  const generatorMetadata = createTestGenerator().toMetadata();
  const k1 = await createTerrainPageCacheKey({
    generatorMetadata,
    chunkX: 1,
    chunkZ: 2,
    chunkSize: 64,
    tileSize: 2,
    terrainOverrides: {
      tiles: [[10, 20, 3], [5, 8, 2]],
      heights: [[1, 2, 12.25]],
    },
  });
  const k2 = await createTerrainPageCacheKey({
    generatorMetadata,
    chunkX: 1,
    chunkZ: 2,
    chunkSize: 64,
    tileSize: 2,
    terrainOverrides: {
      tiles: [[5, 8, 2], [10, 20, 3]],
      heights: [[1, 2, 12.25]],
    },
  });
  assert.equal(k1.id, k2.id);

  const k3 = await createTerrainPageCacheKey({
    generatorMetadata,
    chunkX: 1,
    chunkZ: 2,
    chunkSize: 64,
    tileSize: 2,
    terrainOverrides: {
      tiles: [[5, 8, 2], [10, 20, 4]],
      heights: [[1, 2, 12.25]],
    },
  });
  assert.notEqual(k1.id, k3.id);
});

test('WorkerBackedWorldStore edit and undo with DDC preserves pre-edit terrain page without cache aliasing', async () => {
  const generator = createTestGenerator();
  const surfaceMaskConfig = createSurfaceMaskConfig(null);
  const persistentStore = createInMemoryPersistentStore();
  const memoryStore = new MemoryDerivedCache({ maxBytes: 16 * 1024 * 1024 });
  const metrics = new DerivedCacheMetrics({ publishToPerfCounters: false });
  const derivedCache = new DerivedCache({
    memoryStore,
    persistentStore,
    metrics,
    logger: { warn: () => {} },
    minGenerateMs: 0,
  });

  const fakeWorker = {
    seaDiffractionConfig: null,
    vegetationScatterConfig: null,
    async request(chunkX, chunkZ, { terrainOverrides }) {
      return generateBaseWorldChunk({
        chunkX,
        chunkZ,
        chunkSize: 16,
        worldGenerator: generator,
        surfaceMaskConfig,
        terrainOverrides,
      });
    },
    cancel() { return false; },
    dispose() {},
  };

  const store = new WorkerBackedWorldStore({
    chunkWorker: fakeWorker,
    chunkSize: 16,
    tileSize: 2,
    cacheLimit: 4,
    generator,
    surfaceMaskConfig,
    derivedCache,
  });

  // 1. Generate and cache pre-edit terrain page in DDC.
  const preEdit = await store.requestChunk(0, 0);
  await derivedCache.flushWrites();
  const originalHeights = preEdit.heights.slice();
  const originalTiles = preEdit.tiles.slice();

  // 2. Edit height and tile in-place (which mutates store.cache's page arrays).
  const prevHeight = store.setHeight(3, 3, 77.25);
  const prevTile = store.setTile(3, 3, 5);
  assert.notEqual(prevHeight, 77.25);

  // 3. Undo the edit and evict store.cache so the page is re-fetched from DDC.
  store.setHeight(3, 3, prevHeight);
  store.setTile(3, 3, prevTile);
  store.cache.clear();

  const postUndo = await store.requestChunk(0, 0);
  assert.deepEqual([...postUndo.heights], [...originalHeights]);
  assert.deepEqual([...postUndo.tiles], [...originalTiles]);

  // 4. Even direct external mutation of returned typed arrays must not corrupt DDC memory cache.
  postUndo.heights[0] = -9999;
  postUndo.tiles[0] = 250;
  store.cache.clear();

  const refetched = await store.requestChunk(0, 0);
  assert.deepEqual([...refetched.heights], [...originalHeights]);
  assert.deepEqual([...refetched.tiles], [...originalTiles]);

  store.dispose();
  derivedCache.dispose();
});
