import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const option = (flag, fallback) => {
  const index = process.argv.indexOf(flag);
  return index < 0 ? fallback : process.argv[index + 1];
};

const baseUrl = option('--url', 'http://localhost:5173');
const qaUrl = new URL('/__ddc-bench', baseUrl);
const gridRadius = Number(option('--radius', '2')); // 5x5 = 25 chunks
const chunkSize = Number(option('--chunkSize', '64'));
const output = path.resolve(option('--out', 'tmp/ddc-bench-latest.json'));
const dbName = `drusniel-ddc-bench-${randomUUID()}`;

const browser = await chromium.launch({ headless: !process.argv.includes('--headed') });
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  await context.route(qaUrl.href, (route) => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><title>DDC 64x64 Benchmark</title>',
  }));
  await page.goto(qaUrl.href);

  // Cold pass: generate 25 real 64x64 terrain pages + 25 placement chunks + 1 multi-district city skyline and publish to IndexedDB.
  const cold = await page.evaluate(async ({ testDbName, radius, size }) => {
    const { DerivedCache } = await import('/src/cache/DerivedCache.js');
    const { MemoryDerivedCache } = await import('/src/cache/MemoryDerivedCache.js');
    const { IndexedDbDerivedCacheStore } = await import('/src/cache/IndexedDbDerivedCacheStore.js');
    const { TerrainPageCodec } = await import('/src/cache/TerrainPageCodec.js');
    const { createTerrainPageCacheKey } = await import('/src/cache/TerrainPageRecipe.js');
    const { PlacementChunkCodec } = await import('/src/cache/PlacementChunkCodec.js');
    const { createPlacementChunkCacheKey } = await import('/src/cache/PlacementChunkRecipe.js');
    const { SettlementSkylineCodec } = await import('/src/cache/SettlementSkylineCodec.js');
    const { createSettlementSkylineCacheKey } = await import('/src/cache/SettlementSkylineRecipe.js');
    const { createWorldGenerator } = await import('/src/editor/world/WorldGeneratorFactory.js');
    const { generateBaseWorldChunk } = await import('/src/editor/world/generateWorldChunk.js');
    const { generatePreparedPlacementChunk } = await import('/src/editor/world/PreparedPlacementChunk.js');
    const { SettlementField } = await import('/src/editor/world/settlements/SettlementField.js');
    const { generateSettlementPlan } = await import('/src/editor/world/settlements/SettlementPlanRequest.js');

    const generator = createWorldGenerator({ seed: 1337, chunkSize: size, tileSize: 2 });
    const samplingConfig = { targets: [{ label: 'water', targetTileId: 0, maxCells: 6 }] };
    const cache = new DerivedCache({
      memoryStore: new MemoryDerivedCache({ maxBytes: 128 * 1024 * 1024 }),
      persistentStore: new IndexedDbDerivedCacheStore({ databaseName: testDbName, maxBytes: 256 * 1024 * 1024 }),
      minGenerateMs: 0,
      maxWriteToGenerateRatio: Infinity,
      compression: 'auto',
    });

    const t0 = performance.now();
    let terrainGenMs = 0;
    let placementGenMs = 0;
    let chunkCount = 0;
    for (let dz = -radius; dz <= radius; dz += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        chunkCount += 1;
        const tKey = await createTerrainPageCacheKey({
          generatorMetadata: generator.toMetadata(),
          chunkX: dx,
          chunkZ: dz,
          chunkSize: size,
          tileSize: 2,
        });
        const gt0 = performance.now();
        const tPage = generateBaseWorldChunk({ chunkX: dx, chunkZ: dz, chunkSize: size, tileSize: 2 }, generator);
        const gt = performance.now() - gt0;
        terrainGenMs += gt;
        cache.metrics.recordGenerate(tKey.domain, gt);
        await cache.put(tKey, tPage, TerrainPageCodec, { generateMs: gt });

        const pKey = await createPlacementChunkCacheKey({
          generatorMetadata: generator.toMetadata(),
          chunkX: dx,
          chunkZ: dz,
          chunkSize: size,
          placementSamplingConfig: samplingConfig,
        });
        const gp0 = performance.now();
        const pPage = generatePreparedPlacementChunk(
          { chunkX: dx, chunkZ: dz, chunkSize: size, placementSamplingConfig: samplingConfig },
          generator,
        );
        const gp = performance.now() - gp0;
        placementGenMs += gp;
        cache.metrics.recordGenerate(pKey.domain, gp);
        await cache.put(pKey, pPage, PlacementChunkCodec, { generateMs: gp });
      }
    }

    const benchCity = {
      id: 18, name: 'Benchburg', cellX: 0, cellZ: 0, population: 24,
      capital: true, walls: true, citadel: true, plaza: true, temple: true,
    };
    const gs0 = performance.now();
    const sField = new SettlementField({
      settlements: [benchCity], tileSize: 2, worldSeed: 1337,
      sampleGround: (x, z) => generator.sampleHeight(x, z), isBuildable: () => true,
    });
    const reachCells = sField.entries[0]?.reachCells ?? 64;
    const sArtifact = generateSettlementPlan({ ensureSettlementField: () => sField }, benchCity.id);
    const settlementGenMs = performance.now() - gs0;
    const sKey = await createSettlementSkylineCacheKey({
      generatorMetadata: generator.toMetadata(),
      settlement: benchCity,
      reachCells,
    });
    cache.metrics.recordGenerate(sKey.domain, settlementGenMs);
    await cache.put(sKey, sArtifact, SettlementSkylineCodec, { generateMs: settlementGenMs });

    const wallMs = performance.now() - t0;
    const stats = cache.getStats();
    cache.dispose();
    return { chunkCount, wallMs, terrainGenMs, placementGenMs, settlementGenMs, reachCells, stats };
  }, { testDbName: dbName, radius: gridRadius, size: chunkSize });

  // Warm restart: full page reload (empty L1 memory), read all 25 terrain + 25 placement + 1 city skyline from IndexedDB.
  await page.reload();
  const warm = await page.evaluate(async ({ testDbName, radius, size, reachCells }) => {
    const { DerivedCache } = await import('/src/cache/DerivedCache.js');
    const { MemoryDerivedCache } = await import('/src/cache/MemoryDerivedCache.js');
    const { IndexedDbDerivedCacheStore } = await import('/src/cache/IndexedDbDerivedCacheStore.js');
    const { TerrainPageCodec } = await import('/src/cache/TerrainPageCodec.js');
    const { createTerrainPageCacheKey } = await import('/src/cache/TerrainPageRecipe.js');
    const { PlacementChunkCodec } = await import('/src/cache/PlacementChunkCodec.js');
    const { createPlacementChunkCacheKey } = await import('/src/cache/PlacementChunkRecipe.js');
    const { SettlementSkylineCodec } = await import('/src/cache/SettlementSkylineCodec.js');
    const { createSettlementSkylineCacheKey } = await import('/src/cache/SettlementSkylineRecipe.js');
    const { createWorldGenerator } = await import('/src/editor/world/WorldGeneratorFactory.js');

    const generator = createWorldGenerator({ seed: 1337, chunkSize: size, tileSize: 2 });
    const samplingConfig = { targets: [{ label: 'water', targetTileId: 0, maxCells: 6 }] };
    const cache = new DerivedCache({
      memoryStore: new MemoryDerivedCache({ maxBytes: 128 * 1024 * 1024 }),
      persistentStore: new IndexedDbDerivedCacheStore({ databaseName: testDbName, maxBytes: 256 * 1024 * 1024 }),
      minGenerateMs: 0,
      maxWriteToGenerateRatio: Infinity,
      compression: 'auto',
    });

    const t0 = performance.now();
    let terrainHits = 0;
    let placementHits = 0;
    for (let dz = -radius; dz <= radius; dz += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        const tKey = await createTerrainPageCacheKey({
          generatorMetadata: generator.toMetadata(),
          chunkX: dx,
          chunkZ: dz,
          chunkSize: size,
          tileSize: 2,
        });
        if (await cache.get(tKey, TerrainPageCodec)) terrainHits += 1;

        const pKey = await createPlacementChunkCacheKey({
          generatorMetadata: generator.toMetadata(),
          chunkX: dx,
          chunkZ: dz,
          chunkSize: size,
          placementSamplingConfig: samplingConfig,
        });
        if (await cache.get(pKey, PlacementChunkCodec)) placementHits += 1;
      }
    }

    const benchCity = {
      id: 18, name: 'Benchburg', cellX: 0, cellZ: 0, population: 24,
      capital: true, walls: true, citadel: true, plaza: true, temple: true,
    };
    const sKey = await createSettlementSkylineCacheKey({
      generatorMetadata: generator.toMetadata(),
      settlement: benchCity,
      reachCells,
    });
    const settlementHits = (await cache.get(sKey, SettlementSkylineCodec)) ? 1 : 0;

    const wallMs = performance.now() - t0;
    const stats = cache.getStats();
    cache.dispose();
    await new Promise((resolve) => {
      const req = indexedDB.deleteDatabase(testDbName);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
    return { terrainHits, placementHits, settlementHits, wallMs, stats };
  }, { testDbName: dbName, radius: gridRadius, size: chunkSize, reachCells: cold.reachCells });

  const coldTerrain = cold.stats.metrics.domains['drusniel.terrain-page'];
  const coldPlacement = cold.stats.metrics.domains['drusniel.vegetation'];
  const coldSettlement = cold.stats.metrics.domains['drusniel.settlement'];
  const warmTerrain = warm.stats.metrics.domains['drusniel.terrain-page'];
  const warmPlacement = warm.stats.metrics.domains['drusniel.vegetation'];
  const warmSettlement = warm.stats.metrics.domains['drusniel.settlement'];

  const summary = {
    chunkSize,
    chunks: cold.chunkCount,
    terrain: {
      generateTotalMs: Number(cold.terrainGenMs.toFixed(2)),
      warmLookupDecodeTotalMs: Number((warmTerrain.lookupMs + warmTerrain.decodeMs).toFixed(2)),
      speedup: Number((cold.terrainGenMs / Math.max(0.01, warmTerrain.lookupMs + warmTerrain.decodeMs)).toFixed(2)),
      storedBytes: coldTerrain.writeBytes,
      compressionSavedBytes: coldTerrain.compressionSavedBytes,
      warmHits: warm.terrainHits,
      netSavedMs: Number(warmTerrain.netSavedMs.toFixed(2)),
    },
    placement: {
      generateTotalMs: Number(cold.placementGenMs.toFixed(2)),
      warmLookupDecodeTotalMs: Number((warmPlacement.lookupMs + warmPlacement.decodeMs).toFixed(2)),
      speedup: Number((cold.placementGenMs / Math.max(0.01, warmPlacement.lookupMs + warmPlacement.decodeMs)).toFixed(2)),
      storedBytes: coldPlacement.writeBytes,
      compressionSavedBytes: coldPlacement.compressionSavedBytes,
      warmHits: warm.placementHits,
      netSavedMs: Number(warmPlacement.netSavedMs.toFixed(2)),
    },
    settlement: coldSettlement && warmSettlement ? {
      generateTotalMs: Number(cold.settlementGenMs.toFixed(2)),
      warmLookupDecodeTotalMs: Number((warmSettlement.lookupMs + warmSettlement.decodeMs).toFixed(2)),
      speedup: Number((cold.settlementGenMs / Math.max(0.01, warmSettlement.lookupMs + warmSettlement.decodeMs)).toFixed(2)),
      storedBytes: coldSettlement.writeBytes,
      compressionSavedBytes: coldSettlement.compressionSavedBytes,
      warmHits: warm.settlementHits,
      netSavedMs: Number(warmSettlement.netSavedMs.toFixed(2)),
    } : null,
    coldWallMs: Number(cold.wallMs.toFixed(2)),
    warmWallMs: Number(warm.wallMs.toFixed(2)),
    coldStats: cold.stats,
    warmStats: warm.stats,
  };

  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({
    chunkSize: summary.chunkSize,
    chunks: summary.chunks,
    terrain: summary.terrain,
    placement: summary.placement,
    settlement: summary.settlement,
    coldWallMs: summary.coldWallMs,
    warmWallMs: summary.warmWallMs,
  }, null, 2));
} finally {
  await browser.close();
}
