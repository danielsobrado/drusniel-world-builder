import assert from 'node:assert/strict';
import test from 'node:test';
import { selectMountainRegions } from '../src/editor/world/mountains/SelectMountainRegions.js';
import { PreparedMorphologyCache } from '../src/editor/world/mountains/PreparedMorphologyCache.js';
import { encodeRegionalMorphologyTile, MORPHOLOGY_FIELDS } from '../src/editor/world/mountains/RegionalMorphologyCodec.js';

test('automatic preparation ranks canonical highlands deterministically and excludes lowlands', () => {
  const source = { atlas: { width: 4, height: 2 }, physical: { widthMeters: 4000 },
    bounds: { minCellX: -2, minCellZ: -1, widthCells: 4, heightCells: 2 } };
  const elevations = Uint8Array.from([10, 90, 95, 30, 60, 80, 90, 20]);
  const options = { regionSizeMeters: 1000, automaticRegionCount: 2, minimumRawHeight: 55 };
  assert.deepEqual(selectMountainRegions(source, elevations, options), [[0, -1], [-1, -1]]);
  assert.deepEqual(selectMountainRegions(source, elevations, { ...options, minimumRawHeight: 99 }), []);
});

test('prepared cache rejects wrong identity and damaged entries and treats storage failures as misses', async () => {
  const records = new Map();
  const store = { get: async (key) => records.get(key), put: async (key, entry) => records.set(key, entry) };
  const warnings = [];
  const cache = new PreparedMorphologyCache(store, { digest: async (tile) => JSON.stringify(tile),
    logger: { warn: (...args) => warnings.push(args) } });
  const tile = encodeRegionalMorphologyTile({ originX: 0, originZ: 0, width: 2, height: 2,
    spacingMeters: 32, generatorVersion: 4, cacheKey: 'test',
    ...Object.fromEntries(MORPHOLOGY_FIELDS.map((name) => [name, Float32Array.of(1, 2, 3, 4)])) });
  assert.equal(await cache.read('test'), null);
  await cache.write(tile);
  assert.deepEqual(await cache.read('test'), tile);
  records.get('test').tile = { ...tile, originX: 32 };
  assert.equal(await cache.read('test'), null);
  records.set('wrong', { tile, digest: JSON.stringify(tile) });
  assert.equal(await cache.read('wrong'), null);
  store.put = async () => { throw new Error('quota'); };
  await cache.write(tile);
  await cache.write(tile);
  assert.equal(warnings.length, 2);
});
