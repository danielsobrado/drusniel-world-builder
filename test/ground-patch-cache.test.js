import assert from 'node:assert/strict';
import test from 'node:test';
import { GroundPatchCache } from '../src/editor/stylized/ambient/GroundPatchCache.js';

const descriptor = { revision: '1:2', resolution: 64, extent: 128, gridX: -17, gridZ: 5 };
const snapshot = { data: new Uint16Array([1, 2]), base: 123 };

test('matching descriptors reuse the completed snapshot', () => {
  const cache = new GroundPatchCache();
  const entry = cache.put(descriptor, snapshot);
  assert.equal(cache.get({ ...descriptor }), entry);
  assert.equal(cache.put(descriptor, { data: new Uint16Array([9]), base: 0 }), entry);
  assert.equal(entry.data, snapshot.data);
});

test('revision, lattice, extent and resolution must match exactly', () => {
  const cache = new GroundPatchCache();
  cache.put(descriptor, snapshot);
  for (const change of [{ revision: '1:3' }, { resolution: 128 }, { extent: 256 }, { gridX: -16 }, { gridZ: 6 }]) {
    assert.equal(cache.get({ ...descriptor, ...change }), null);
  }
});

test('bounded LRU retains recent entries and does not invalidate held snapshots', () => {
  const cache = new GroundPatchCache();
  const held = cache.put(descriptor, snapshot);
  for (let gridX = 0; gridX < 3; gridX++) cache.put({ ...descriptor, gridX }, snapshot);
  cache.get(descriptor);
  cache.put({ ...descriptor, gridX: 3 }, snapshot);
  assert.equal(cache.get({ ...descriptor, gridX: 0 }), null);
  assert.equal(cache.get(descriptor), held);
  cache.clear();
  assert.equal(cache.get(descriptor), null);
  assert.equal(held.base, 123);
});

test('world owners cannot share snapshots accidentally', () => {
  const a = new GroundPatchCache(), b = new GroundPatchCache();
  a.put(descriptor, snapshot);
  assert.equal(b.get(descriptor), null);
});
