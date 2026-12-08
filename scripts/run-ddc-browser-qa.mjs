import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const option = (flag, fallback) => {
  const index = process.argv.indexOf(flag);
  return index < 0 ? fallback : process.argv[index + 1];
};

const baseUrl = option('--url', 'http://localhost:5173');
const qaUrl = new URL('/__ddc-browser-qa', baseUrl);
const output = path.resolve(option('--out', 'tmp/ddc-browser-qa.json'));
const dbName = `drusniel-ddc-qa-${randomUUID()}`;
const browser = await chromium.launch({ headless: !process.argv.includes('--headed') });
const report = { passed: false, dbName, checks: {}, stats: {}, errors: [] };

try {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on('pageerror', (error) => report.errors.push(error.message));
  await context.route(qaUrl.href, (route) => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><title>DDC Browser QA</title>',
  }));
  await page.goto(qaUrl.href);

  // 1. Cold write + determinism check for real terrain page and placement chunk.
  const cold = await page.evaluate(async (testDbName) => {
    const { DerivedCache } = await import('/src/cache/DerivedCache.js');
    const { MemoryDerivedCache } = await import('/src/cache/MemoryDerivedCache.js');
    const { IndexedDbDerivedCacheStore } = await import('/src/cache/IndexedDbDerivedCacheStore.js');
    const { TerrainPageCodec } = await import('/src/cache/TerrainPageCodec.js');
    const { createTerrainPageCacheKey } = await import('/src/cache/TerrainPageRecipe.js');
    const { PlacementChunkCodec } = await import('/src/cache/PlacementChunkCodec.js');
    const { createPlacementChunkCacheKey } = await import('/src/cache/PlacementChunkRecipe.js');
    const { createWorldGenerator } = await import('/src/editor/world/WorldGeneratorFactory.js');
    const { generateBaseWorldChunk } = await import('/src/editor/world/generateWorldChunk.js');
    const { generatePreparedPlacementChunk } = await import('/src/editor/world/PreparedPlacementChunk.js');

    const generator = createWorldGenerator({ seed: 4242, chunkSize: 16, tileSize: 2 });
    const terrainPageA = generateBaseWorldChunk({ chunkX: 1, chunkZ: -1, chunkSize: 16, tileSize: 2 }, generator);
    const terrainPageB = generateBaseWorldChunk({ chunkX: 1, chunkZ: -1, chunkSize: 16, tileSize: 2 }, generator);
    const samplingConfig = { targets: [{ label: 'water', targetTileId: 0, maxCells: 3 }] };
    const placementA = generatePreparedPlacementChunk(
      { chunkX: 1, chunkZ: -1, chunkSize: 16, placementSamplingConfig: samplingConfig },
      generator,
    );
    const placementB = generatePreparedPlacementChunk(
      { chunkX: 1, chunkZ: -1, chunkSize: 16, placementSamplingConfig: samplingConfig },
      generator,
    );

    const terrainKey = await createTerrainPageCacheKey({
      generatorMetadata: generator.toMetadata(),
      chunkX: 1,
      chunkZ: -1,
      chunkSize: 16,
      tileSize: 2,
    });
    const placementKey = await createPlacementChunkCacheKey({
      generatorMetadata: generator.toMetadata(),
      chunkX: 1,
      chunkZ: -1,
      chunkSize: 16,
      placementSamplingConfig: samplingConfig,
    });

    const store = new IndexedDbDerivedCacheStore({
      databaseName: testDbName,
      maxBytes: 32 * 1024 * 1024,
    });
    const cache = new DerivedCache({
      memoryStore: new MemoryDerivedCache({ maxBytes: 16 * 1024 * 1024 }),
      persistentStore: store,
      minGenerateMs: 0,
      maxWriteToGenerateRatio: Infinity,
      compression: 'auto',
    });

    const terrainDeterministic = await cache.verifyDeterminism(terrainKey, TerrainPageCodec, terrainPageA, terrainPageB);
    const placementDeterministic = await cache.verifyDeterminism(placementKey, PlacementChunkCodec, placementA, placementB);

    const wroteTerrain = await cache.put(terrainKey, terrainPageA, TerrainPageCodec, { generateMs: 12 });
    const wrotePlacement = await cache.put(placementKey, placementA, PlacementChunkCodec, { generateMs: 9 });
    const stats = cache.getStats();
    cache.dispose();
    return {
      terrainDeterministic,
      placementDeterministic,
      wroteTerrain,
      wrotePlacement,
      terrainKeyId: terrainKey.id,
      placementKeyId: placementKey.id,
      expectedTerrainTiles: [...terrainPageA.tiles.slice(0, 16)],
      expectedTerrainHeights: [...terrainPageA.heights.slice(0, 16)],
      expectedPlacementTiles: [...placementA.tiles.slice(0, 16)],
      stats,
    };
  }, dbName);

  assert.equal(cold.terrainDeterministic, true, 'Terrain page encoding must be deterministic');
  assert.equal(cold.placementDeterministic, true, 'Placement chunk encoding must be deterministic');
  assert.equal(cold.wroteTerrain, true, 'Terrain page must persist to IndexedDB');
  assert.equal(cold.wrotePlacement, true, 'Placement chunk must persist to IndexedDB');
  report.checks.coldWriteAndDeterminism = true;
  report.stats.cold = cold.stats;

  // 2. Reload page (empty L1 memory) -> verify persistent IndexedDB hits for both domains.
  await page.reload();
  const warm = await page.evaluate(async (testDbName) => {
    const { DerivedCache } = await import('/src/cache/DerivedCache.js');
    const { MemoryDerivedCache } = await import('/src/cache/MemoryDerivedCache.js');
    const { IndexedDbDerivedCacheStore } = await import('/src/cache/IndexedDbDerivedCacheStore.js');
    const { TerrainPageCodec } = await import('/src/cache/TerrainPageCodec.js');
    const { createTerrainPageCacheKey } = await import('/src/cache/TerrainPageRecipe.js');
    const { PlacementChunkCodec } = await import('/src/cache/PlacementChunkCodec.js');
    const { createPlacementChunkCacheKey } = await import('/src/cache/PlacementChunkRecipe.js');
    const { createWorldGenerator } = await import('/src/editor/world/WorldGeneratorFactory.js');

    const generator = createWorldGenerator({ seed: 4242, chunkSize: 16, tileSize: 2 });
    const samplingConfig = { targets: [{ label: 'water', targetTileId: 0, maxCells: 3 }] };
    const terrainKey = await createTerrainPageCacheKey({
      generatorMetadata: generator.toMetadata(),
      chunkX: 1,
      chunkZ: -1,
      chunkSize: 16,
      tileSize: 2,
    });
    const placementKey = await createPlacementChunkCacheKey({
      generatorMetadata: generator.toMetadata(),
      chunkX: 1,
      chunkZ: -1,
      chunkSize: 16,
      placementSamplingConfig: samplingConfig,
    });

    const cache = new DerivedCache({
      memoryStore: new MemoryDerivedCache({ maxBytes: 16 * 1024 * 1024 }),
      persistentStore: new IndexedDbDerivedCacheStore({ databaseName: testDbName, maxBytes: 32 * 1024 * 1024 }),
      minGenerateMs: 0,
      maxWriteToGenerateRatio: Infinity,
    });

    const terrainHit = await cache.get(terrainKey, TerrainPageCodec);
    const placementHit = await cache.get(placementKey, PlacementChunkCodec);
    const stats = cache.getStats();
    cache.dispose();
    return {
      hasTerrain: terrainHit !== null,
      hasPlacement: placementHit !== null,
      terrainTiles: terrainHit ? [...terrainHit.tiles.slice(0, 16)] : null,
      terrainHeights: terrainHit ? [...terrainHit.heights.slice(0, 16)] : null,
      placementTiles: placementHit ? [...placementHit.tiles.slice(0, 16)] : null,
      stats,
    };
  }, dbName);

  assert.equal(warm.hasTerrain, true, 'Reload must hit persistent terrain DDC');
  assert.equal(warm.hasPlacement, true, 'Reload must hit persistent placement DDC');
  assert.deepEqual(warm.terrainTiles, cold.expectedTerrainTiles);
  assert.deepEqual(warm.terrainHeights, cold.expectedTerrainHeights);
  assert.deepEqual(warm.placementTiles, cold.expectedPlacementTiles);
  assert.equal(warm.stats.metrics.totals.persistentHits, 2);
  report.checks.warmReloadHits = true;
  report.stats.warm = warm.stats;

  // 3. Corrupt the stored blob directly in IndexedDB -> verify quarantine, miss, and clean recovery.
  const corrupt = await page.evaluate(async ({ testDbName, terrainKeyId }) => {
    await new Promise((resolve, reject) => {
      const req = indexedDB.open(testDbName);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('blobs', 'readwrite');
        tx.objectStore('blobs').put({ key: terrainKeyId, bytes: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]) });
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      };
    });

    const { DerivedCache } = await import('/src/cache/DerivedCache.js');
    const { MemoryDerivedCache } = await import('/src/cache/MemoryDerivedCache.js');
    const { IndexedDbDerivedCacheStore } = await import('/src/cache/IndexedDbDerivedCacheStore.js');
    const { TerrainPageCodec } = await import('/src/cache/TerrainPageCodec.js');
    const { createTerrainPageCacheKey } = await import('/src/cache/TerrainPageRecipe.js');
    const { createWorldGenerator } = await import('/src/editor/world/WorldGeneratorFactory.js');
    const { generateBaseWorldChunk } = await import('/src/editor/world/generateWorldChunk.js');

    const generator = createWorldGenerator({ seed: 4242, chunkSize: 16, tileSize: 2 });
    const terrainKey = await createTerrainPageCacheKey({
      generatorMetadata: generator.toMetadata(),
      chunkX: 1,
      chunkZ: -1,
      chunkSize: 16,
      tileSize: 2,
    });
    const cache = new DerivedCache({
      memoryStore: new MemoryDerivedCache({ maxBytes: 16 * 1024 * 1024 }),
      persistentStore: new IndexedDbDerivedCacheStore({ databaseName: testDbName, maxBytes: 32 * 1024 * 1024 }),
      minGenerateMs: 0,
      maxWriteToGenerateRatio: Infinity,
      logger: { warn() {} },
    });

    const corruptResult = await cache.get(terrainKey, TerrainPageCodec);
    const fresh = generateBaseWorldChunk({ chunkX: 1, chunkZ: -1, chunkSize: 16, tileSize: 2 }, generator);
    await cache.put(terrainKey, fresh, TerrainPageCodec, { generateMs: 10 });
    cache.memoryStore.clear();
    const recovered = await cache.get(terrainKey, TerrainPageCodec);
    const stats = cache.getStats();
    cache.dispose();
    return {
      corruptResult,
      recovered: recovered !== null,
      corruptDiscards: stats.metrics.totals.corruptDiscards,
    };
  }, { testDbName: dbName, terrainKeyId: cold.terrainKeyId });

  assert.equal(corrupt.corruptResult, null, 'Corrupt IndexedDB record must degrade to a cache miss');
  assert.equal(corrupt.corruptDiscards, 1, 'Corrupt record discard must be recorded in metrics');
  assert.equal(corrupt.recovered, true, 'Regenerated record must replace quarantined entry');
  report.checks.corruptionQuarantineAndRecovery = true;

  // 4. Multi-tab concurrent reads/writes against the same real IndexedDB database.
  const pageB = await context.newPage();
  pageB.on('pageerror', (error) => report.errors.push(error.message));
  await pageB.goto(qaUrl.href);
  const runTabWork = (targetPage, offset) => targetPage.evaluate(async ({ testDbName, chunkOffset }) => {
    const { DerivedCache } = await import('/src/cache/DerivedCache.js');
    const { MemoryDerivedCache } = await import('/src/cache/MemoryDerivedCache.js');
    const { IndexedDbDerivedCacheStore } = await import('/src/cache/IndexedDbDerivedCacheStore.js');
    const { TerrainPageCodec } = await import('/src/cache/TerrainPageCodec.js');
    const { createTerrainPageCacheKey } = await import('/src/cache/TerrainPageRecipe.js');
    const { createWorldGenerator } = await import('/src/editor/world/WorldGeneratorFactory.js');
    const { generateBaseWorldChunk } = await import('/src/editor/world/generateWorldChunk.js');

    const generator = createWorldGenerator({ seed: 4242, chunkSize: 16, tileSize: 2 });
    const cache = new DerivedCache({
      memoryStore: new MemoryDerivedCache({ maxBytes: 16 * 1024 * 1024 }),
      persistentStore: new IndexedDbDerivedCacheStore({ databaseName: testDbName, maxBytes: 32 * 1024 * 1024 }),
      minGenerateMs: 0,
      maxWriteToGenerateRatio: Infinity,
    });

    const keys = [];
    for (let i = 0; i < 4; i += 1) {
      const cx = i + chunkOffset;
      const cz = 0;
      const key = await createTerrainPageCacheKey({
        generatorMetadata: generator.toMetadata(),
        chunkX: cx,
        chunkZ: cz,
        chunkSize: 16,
        tileSize: 2,
      });
      keys.push({ key, cx, cz });
      const pageData = generateBaseWorldChunk({ chunkX: cx, chunkZ: cz, chunkSize: 16, tileSize: 2 }, generator);
      await cache.put(key, pageData, TerrainPageCodec, { generateMs: 10 });
    }
    cache.memoryStore.clear();
    let hits = 0;
    for (const { key } of keys) {
      const loaded = await cache.get(key, TerrainPageCodec);
      if (loaded) hits += 1;
    }
    cache.dispose();
    return { hits, total: keys.length };
  }, { testDbName: dbName, chunkOffset: offset });

  const [tabA, tabB] = await Promise.all([runTabWork(page, 0), runTabWork(pageB, 2)]);
  await pageB.close();
  assert.equal(tabA.hits, tabA.total, 'Tab A must read all concurrent entries cleanly');
  assert.equal(tabB.hits, tabB.total, 'Tab B must read all concurrent entries cleanly');
  report.checks.multiTabConcurrentAccess = true;

  // 5. Complete cache clear + quota fallback resilience.
  const resilience = await page.evaluate(async (testDbName) => {
    const { DerivedCache } = await import('/src/cache/DerivedCache.js');
    const { MemoryDerivedCache } = await import('/src/cache/MemoryDerivedCache.js');
    const { IndexedDbDerivedCacheStore } = await import('/src/cache/IndexedDbDerivedCacheStore.js');
    const { CacheQuotaError } = await import('/src/cache/DerivedCacheErrors.js');
    const { TerrainPageCodec } = await import('/src/cache/TerrainPageCodec.js');
    const { createTerrainPageCacheKey } = await import('/src/cache/TerrainPageRecipe.js');
    const { createWorldGenerator } = await import('/src/editor/world/WorldGeneratorFactory.js');
    const { generateBaseWorldChunk } = await import('/src/editor/world/generateWorldChunk.js');

    const generator = createWorldGenerator({ seed: 4242, chunkSize: 16, tileSize: 2 });
    const key = await createTerrainPageCacheKey({
      generatorMetadata: generator.toMetadata(),
      chunkX: 1,
      chunkZ: -1,
      chunkSize: 16,
      tileSize: 2,
    });
    const store = new IndexedDbDerivedCacheStore({ databaseName: testDbName, maxBytes: 32 * 1024 * 1024 });
    const cache = new DerivedCache({
      memoryStore: new MemoryDerivedCache({ maxBytes: 16 * 1024 * 1024 }),
      persistentStore: store,
      minGenerateMs: 0,
      maxWriteToGenerateRatio: Infinity,
      logger: { warn() {} },
    });

    await cache.clear();
    const afterClear = await cache.get(key, TerrainPageCodec);
    store.put = async () => { throw new CacheQuotaError('Simulated browser quota limit'); };
    const fresh = generateBaseWorldChunk({ chunkX: 1, chunkZ: -1, chunkSize: 16, tileSize: 2 }, generator);
    const wroteOnQuota = await cache.put(key, fresh, TerrainPageCodec, { generateMs: 10 });
    const memoryHitAfterQuota = await cache.get(key, TerrainPageCodec);
    const quotaSkips = cache.getStats().metrics.totals.quotaSkips;
    cache.dispose();
    await new Promise((resolve) => {
      const req = indexedDB.deleteDatabase(testDbName);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
    return {
      afterClear,
      wroteOnQuota,
      memoryHitAfterQuota: memoryHitAfterQuota !== null,
      quotaSkips,
    };
  }, dbName);

  assert.equal(resilience.afterClear, null, 'Cache clear must remove persistent records');
  assert.equal(resilience.wroteOnQuota, false, 'Quota failure must skip persistent write without throwing');
  assert.equal(resilience.memoryHitAfterQuota, true, 'Memory L1 must keep serving after quota skip');
  assert.equal(resilience.quotaSkips, 1, 'Quota skip must be counted in metrics');
  report.checks.clearAndQuotaFallback = true;

  assert.deepEqual(report.errors, [], 'Browser QA must complete with zero uncaught page errors');
  report.passed = true;
} catch (error) {
  report.failure = error.message;
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
