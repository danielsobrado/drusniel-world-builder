import assert from 'node:assert/strict';
import test from 'node:test';
import { FarTerrainSampleCache } from '../src/editor/world/FarTerrainSampleCache.js';

test('returning to an exact origin reuses double-precision samples', () => {
  const cache = new FarTerrainSampleCache(32);
  let calls = 0;
  const generator = { sampleMacroColumn(x, z) { calls++; return { height: x / 7 + z / 13, tileId: 4 }; } };
  cache.select(0, 0, 2);
  const result = cache.sample(0, -71, 19, generator);
  cache.select(128, 0, 2);
  const translated = cache.sample(0, -7, 19, generator);
  assert.notEqual(translated.height, result.height);
  cache.select(0, 0, 2);
  assert.deepEqual(cache.sample(0, -71, 19, generator), result);
  assert.equal(calls, 2);
  assert.equal(cache.hits, 1);
  cache.clear();
  assert.equal(cache.byteLength, 0);
  cache.select(0, 0, 2);
  assert.deepEqual(cache.sample(0, -71, 19, generator), result);
  assert.equal(calls, 3);
});

test('partial rebuilds reuse only completed samples and oldest origins are recycled', () => {
  const cache = new FarTerrainSampleCache(2);
  const generator = { sampleMacroColumn(x, z) { return { height: x + z, tileId: 7 }; } };
  cache.select(0, 0, 2);
  cache.sample(0, 0, 0, generator);
  cache.select(0, 0, 2);
  assert.equal(cache.sample(0, 0, 0, generator).height, 0);
  assert.equal(cache.sample(1, 1, 2, generator).height, 3);
  cache.select(128, 0, 2);
  cache.sample(0, 64, 0, generator);
  const bytes = cache.byteLength;
  cache.select(256, 0, 2);
  assert.equal(cache.sample(0, 128, 0, generator).height, 128);
  assert.equal(cache.byteLength, bytes);
  cache.select(0, 0, 2);
  assert.equal(cache.sample(0, 0, 0, generator).height, 0);
  assert.equal(cache.hits, 1);
  assert.equal(cache.misses, 5);
  assert.equal(bytes, 52);
});

test('missing settlement plans are never cached', () => {
  const cache = new FarTerrainSampleCache(8);
  cache.select(0, 0, 2);
  const generator = { sampleMacroColumn() { throw new Error('settlement plan required'); } };
  assert.throws(() => cache.sample(0, 0, 0, generator), /settlement plan required/);
  assert.equal(cache.misses, 0);
  assert.deepEqual(cache.sample(0, 0, 0, { sampleMacroColumn: () => ({ height: 9, tileId: 3 }) }),
    { height: 9, tileId: 3 });
});

test('a changed sampling scale cannot reuse an origin from another scale', () => {
  const cache = new FarTerrainSampleCache(1);
  const generator = { sampleMacroColumn(x) { return { height: x, tileId: 1 }; } };
  cache.select(128, 0, 2);
  cache.sample(0, 64, 0, generator);
  cache.select(128, 0, 4);
  assert.equal(cache.sample(0, 32, 0, generator).height, 32);
  assert.equal(cache.hits, 0);
});
