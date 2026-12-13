import assert from 'node:assert/strict';
import test from 'node:test';
import { cloudCacheWindow, CLOUD_CACHE_EXTENT, CLOUD_CACHE_GRID, CLOUD_CACHE_SIZE, CLOUD_CACHE_EDGE } from '../src/editor/stylized/sky/cloudNoiseCachePolicy.js';

test('small motion in noise coordinates retains the existing window', () => {
  const first = cloudCacheWindow(9, -5);
  assert.deepEqual(first, { x: 8, y: -4 });
  assert.equal(cloudCacheWindow(11.9, -7.9, first), first);
});

test('movement and wrap discontinuities recenter on the same texel lattice', () => {
  const first = cloudCacheWindow(0, 0);
  const next = cloudCacheWindow(4, -4, first);
  assert.notEqual(next, first);
  assert.deepEqual(next, { x: 4, y: -4 });
  assert.deepEqual(cloudCacheWindow(511.9, -511.9, next), { x: 512, y: -512 });
  assert.equal(CLOUD_CACHE_GRID / (CLOUD_CACHE_EXTENT / CLOUD_CACHE_SIZE) % 1, 0);
});

test('focus remains inside the blend margin, and invalid input cannot publish', () => {
  for (const [x, y] of [[-123.9, 0.1], [800, -900], [0, 0]]) {
    const center = cloudCacheWindow(x, y);
    assert.ok(Math.max(Math.abs(x - center.x), Math.abs(y - center.y)) < CLOUD_CACHE_EXTENT / 2 - CLOUD_CACHE_EDGE);
  }
  assert.ok(CLOUD_CACHE_GRID < CLOUD_CACHE_EXTENT / 2 - CLOUD_CACHE_EDGE);
  assert.equal(cloudCacheWindow(NaN, 0), null);
  assert.equal(cloudCacheWindow(0, Infinity), null);
});
