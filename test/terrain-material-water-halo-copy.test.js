import assert from 'node:assert/strict';
import test from 'node:test';
import { captureTerrainWaterHalo } from '../src/editor/materials/TerrainMaterialWaterHalo.js';

function fixture(chunkSize, radius, originX, originZ) {
  const pages = new Map();
  const minX = originX - radius, minZ = originZ - radius;
  const size = chunkSize + radius * 2;
  for (let z = Math.floor(minZ / chunkSize); z <= Math.floor((minZ + size - 1) / chunkSize); z++) {
    for (let x = Math.floor(minX / chunkSize); x <= Math.floor((minX + size - 1) / chunkSize); x++) {
      const surfaceMaskPixels = Uint8Array.from({ length: chunkSize ** 2 * 4 }, (_, i) =>
        (x * 53 + z * 31 + i * 17 + Math.floor(i / 4) * 7) & 255);
      pages.set(`${x}:${z}`, { surfaceMaskPixels });
    }
  }
  return { chunkSize, radius, originX, originZ, pages, pageAt: (x, z) => pages.get(`${x}:${z}`) };
}

function reference({ chunkSize, radius, originX, originZ, pageAt }) {
  if (radius <= 0) return null;
  const size = chunkSize + radius * 2;
  const pixels = new Uint8Array(size * size);
  for (let z = 0; z < size; z++) {
    const worldZ = originZ + z - radius;
    const chunkZ = Math.floor(worldZ / chunkSize);
    const localZ = worldZ - chunkZ * chunkSize;
    for (let x = 0; x < size; x++) {
      const worldX = originX + x - radius;
      const chunkX = Math.floor(worldX / chunkSize);
      const localX = worldX - chunkX * chunkSize;
      const page = pageAt(chunkX, chunkZ);
      if (!page) return null;
      pixels[z * size + x] = page.surfaceMaskPixels[(localZ * chunkSize + localX) * 4 + 2];
    }
  }
  return { pixels, size, radius };
}

test('matches per-cell reference across edges, corners and signed coordinates', () => {
  for (const n of [1, 4, 16, 64]) for (const r of [1, 4, n + 1]) {
    for (const [x, z] of [[0, 0], [-n, -2 * n], [2 * n, -n], [-1, 2]]) {
      const input = fixture(n, r, x, z);
      assert.deepEqual(captureTerrainWaterHalo(input), reference(input));
    }
  }
});

test('missing any required resident chunk defers publication', () => {
  const input = fixture(4, 1, -4, 0);
  for (const [key, page] of [...input.pages]) {
    input.pages.delete(key);
    assert.equal(captureTerrainWaterHalo(input), null);
    input.pages.set(key, page);
  }
  assert.deepEqual(captureTerrainWaterHalo(input), reference(input));
});

test('default 64-cell chunk and 4-cell halo use nine page lookups', () => {
  const input = fixture(64, 4, 0, 0);
  let calls = 0;
  const counted = { ...input, pageAt: (x, z) => { calls++; return input.pageAt(x, z); } };
  const candidate = captureTerrainWaterHalo(counted);
  assert.equal(calls, 9);
  calls = 0;
  assert.deepEqual(candidate, reference(counted));
  assert.equal(calls, 72 ** 2);
});

test('zero radius does not allocate or read pages', () => {
  assert.equal(captureTerrainWaterHalo({ ...fixture(4, 0, 0, 0), pageAt: () => assert.fail() }), null);
});

test('captures fresh source bytes on each request without sharing returned buffers', () => {
  const input = fixture(4, 1, 0, 0);
  const first = captureTerrainWaterHalo(input);
  input.pages.get('0:0').surfaceMaskPixels[2] ^= 255;
  const second = captureTerrainWaterHalo(input);
  assert.notDeepEqual(first.pixels, second.pixels);
  assert.deepEqual(second, reference(input));
  assert.notEqual(first.pixels.buffer, second.pixels.buffer);
});
