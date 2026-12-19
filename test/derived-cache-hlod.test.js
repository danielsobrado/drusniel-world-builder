import assert from 'node:assert/strict';
import test from 'node:test';
import { DerivedCache } from '../src/cache/DerivedCache.js';
import { MemoryDerivedCache } from '../src/cache/MemoryDerivedCache.js';
import { CacheCorruptionError } from '../src/cache/DerivedCacheErrors.js';
import { SettlementSkylineCodec } from '../src/cache/SettlementSkylineCodec.js';
import { createSettlementSkylineCacheKey } from '../src/cache/SettlementSkylineRecipe.js';
import { HlodClusterCodec } from '../src/cache/HlodClusterCodec.js';
import { createHlodClusterCacheKey } from '../src/cache/HlodClusterRecipe.js';
import { SettlementField } from '../src/editor/world/settlements/SettlementField.js';
import { generateSettlementPlan } from '../src/editor/world/settlements/SettlementPlanRequest.js';
import { SettlementPlanPreparation } from '../src/editor/world/settlements/view/SettlementPlanPreparation.js';
import { waitFor } from './helpers/async.js';

const city = {
  id: 18,
  name: 'Ilondar',
  cellX: 500,
  cellZ: -300,
  population: 26,
  capital: true,
  walls: true,
  citadel: true,
  plaza: true,
  temple: true,
};

function createCityField() {
  return new SettlementField({
    settlements: [city],
    tileSize: 2,
    worldSeed: 777,
    routes: [[[400, -300], [600, -300]]],
    sampleGround: (x, z) => Math.sin(x * 0.01) * 4 + Math.cos(z * 0.013) * 3,
    isBuildable: () => true,
  });
}

test('SettlementSkylineCodec round-trips full worker settlement plans and district skylines bit-for-bit via DerivedCache', async () => {
  const sourceField = createCityField();
  const artifact = generateSettlementPlan({ ensureSettlementField: () => sourceField }, city.id);
  assert.ok(artifact.skyline.districts.length > 1, 'city produces multiple 96 m districts');

  const cache = new DerivedCache({
    memoryStore: new MemoryDerivedCache({ maxBytes: 64 * 1024 * 1024 }),
    minGenerateMs: 0,
    maxWriteToGenerateRatio: Infinity,
    compression: 'auto',
  });
  const key = await createSettlementSkylineCacheKey({
    generatorMetadata: { seed: 777, version: 1 },
    settlement: city,
    reachCells: sourceField.entries[0].reachCells,
  });

  await cache.put(key, artifact, SettlementSkylineCodec, { generateMs: 120 });
  const decoded = await cache.get(key, SettlementSkylineCodec);

  assert.ok(decoded);
  assert.equal(decoded.settlementId, artifact.settlementId);
  assert.deepEqual(decoded.plan, artifact.plan);
  assert.deepEqual(decoded.skyline.positions, artifact.skyline.positions);
  assert.deepEqual(decoded.skyline.normals, artifact.skyline.normals);
  assert.deepEqual(decoded.skyline.colors, artifact.skyline.colors);
  assert.deepEqual(decoded.skyline.indices, artifact.skyline.indices);
  assert.deepEqual(decoded.skyline.sphere, artifact.skyline.sphere);
  assert.deepEqual(decoded.skyline.aabb, artifact.skyline.aabb);
  assert.equal(decoded.skyline.geometricError, artifact.skyline.geometricError);
  assert.deepEqual(decoded.skyline.districts, artifact.skyline.districts);

  // Tamper with index out of bounds -> throws CacheCorruptionError
  const raw = SettlementSkylineCodec.encode(artifact);
  const corrupt = raw.slice();
  corrupt[corrupt.length - 2] = 0xff;
  corrupt[corrupt.length - 1] = 0xff;
  assert.throws(() => SettlementSkylineCodec.decode(corrupt), CacheCorruptionError);
});

test('HlodClusterCodec round-trips construction/geology mesh hulls and canopy stand lobe tables', async () => {
  const cache = new DerivedCache({
    memoryStore: new MemoryDerivedCache({ maxBytes: 32 * 1024 * 1024 }),
    minGenerateMs: 0,
    maxWriteToGenerateRatio: Infinity,
  });

  const meshCluster = {
    kind: 'geology',
    clusterId: 'hlod:geology:L1:2:-3',
    origin: { x: 512, z: -768 },
    positions: new Float32Array([0, 0, 0, 10, 0, 0, 0, 12, 8]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    colors: new Float32Array([0.5, 0.5, 0.5, 0.6, 0.6, 0.6, 0.8, 0.85, 0.9]),
    indices: new Uint16Array([0, 1, 2]),
    sphere: { center: [5, 6, 4], radius: 9.5 },
    aabb: { minX: 0, maxX: 10, minY: 0, maxY: 12, minZ: 0, maxZ: 8 },
    geometricError: 1.85,
  };
  const geoKey = await createHlodClusterCacheKey({
    kind: 'geology',
    clusterId: meshCluster.clusterId,
    generatorMetadata: { seed: 42 },
  });
  await cache.put(geoKey, meshCluster, HlodClusterCodec, { generateMs: 18 });
  const decodedMesh = await cache.get(geoKey, HlodClusterCodec);
  assert.deepEqual(decodedMesh.positions, meshCluster.positions);
  assert.deepEqual(decodedMesh.colors, meshCluster.colors);
  assert.deepEqual(decodedMesh.indices, meshCluster.indices);
  assert.equal(decodedMesh.geometricError, meshCluster.geometricError);

  const canopyCluster = {
    kind: 'canopy',
    clusterId: 'hlod:canopy:L2:1:0',
    origin: { x: 512, z: 0 },
    lobeStride: 12,
    lobeData: new Float32Array([
      12, 8, -20, 32, 18, 28, 0.42, 0.75, 0.28, 0.46, 0.22, 0.15,
      64, 11, -80, 44, 22, 40, 0.81, 0.12, 0.25, 0.43, 0.20, 0.0,
    ]),
    sphere: { center: [38, 15, -50], radius: 96 },
    aabb: { minX: -10, maxX: 90, minY: 0, maxY: 33, minZ: -110, maxZ: 10 },
    geometricError: 2.8,
  };
  const canopyKey = await createHlodClusterCacheKey({
    kind: 'canopy',
    clusterId: canopyCluster.clusterId,
    generatorMetadata: { seed: 42 },
  });
  await cache.put(canopyKey, canopyCluster, HlodClusterCodec, { generateMs: 12 });
  const decodedCanopy = await cache.get(canopyKey, HlodClusterCodec);
  assert.equal(decodedCanopy.lobeData.length / decodedCanopy.lobeStride, 2);
  assert.deepEqual(decodedCanopy.lobeData, canopyCluster.lobeData);

  // Also test raw binary codec round-trip (L2 IndexedDB decode path):
  const binaryDecodedCanopy = HlodClusterCodec.decode(HlodClusterCodec.encode(canopyCluster));
  assert.equal(binaryDecodedCanopy.lobeCount, 2);
  assert.deepEqual(binaryDecodedCanopy.lobeData, canopyCluster.lobeData);
});

test('SettlementPlanPreparation serves warm reloads from DerivedCache with 0 worker dispatches and invalidates on local terrain override', async () => {
  const cache = new DerivedCache({
    memoryStore: new MemoryDerivedCache({ maxBytes: 64 * 1024 * 1024 }),
    minGenerateMs: 0,
    maxWriteToGenerateRatio: Infinity,
  });

  let workerCalls = 0;
  let heightSig = 'rev0';
  let heightEntries = [];
  const makeStore = () => ({
    baseTerrainRevision: 1,
    worldStateEpoch: 1,
    derivedCache: cache,
    generator: { toMetadata: () => ({ seed: 777, version: 1 }) },
    heightOverrides: {
      signature: () => heightSig,
      entriesInRect: () => heightEntries,
    },
    chunkWorker: {
      request: async () => {
        workerCalls += 1;
        return generateSettlementPlan({ ensureSettlementField: () => createCityField() }, city.id);
      },
    },
  });

  // Cold pass: calls worker once and writes asynchronously to DDC.
  const field1 = createCityField();
  const prep1 = new SettlementPlanPreparation();
  prep1.configure(field1, makeStore());
  prep1.get(field1.entries[0], 10);
  await waitFor(() => { prep1.advance(() => false); return !prep1.pending; }, { label: 'settlement preparation to finish' });
  await cache.flushWrites();
  assert.equal(workerCalls, 1);
  assert.ok(field1.entries[0].plan);
  assert.ok(field1.entries[0].skyline);

  // Warm reload (fresh field + fresh preparation, same DerivedCache): 0 worker calls!
  const field2 = createCityField();
  const prep2 = new SettlementPlanPreparation();
  prep2.configure(field2, makeStore());
  prep2.get(field2.entries[0], 10);
  await waitFor(() => { prep2.advance(() => false); return !prep2.pending; }, { label: 'settlement preparation to finish' });
  assert.equal(workerCalls, 1, 'warm reload served from DDC without touching worker');
  assert.deepEqual(field2.entries[0].skyline.positions, field1.entries[0].skyline.positions);

  // Sculpting terrain inside the settlement reach changes the local override recipe -> misses DDC and rebuilds!
  heightSig = 'rev1';
  heightEntries = [[120, 14.5]];
  const field3 = createCityField();
  const prep3 = new SettlementPlanPreparation();
  prep3.configure(field3, makeStore());
  prep3.get(field3.entries[0], 10);
  await waitFor(() => { prep3.advance(() => false); return !prep3.pending; }, { label: 'settlement preparation to finish' });
  assert.equal(workerCalls, 2, 'local terrain override deterministically invalidated only the edited settlement');
});
