import assert from 'node:assert/strict';
import test from 'node:test';
import { createTerrainBakeNeighborResolver } from '../src/editor/materials/TerrainBakeNeighborResolver.js';

const PAD = 2;
function fixture(chunkSize, mask, chunkX = -2, chunkZ = 3) {
  const page = { originX: chunkX * chunkSize, originZ: chunkZ * chunkSize };
  const pages = new Map();
  const min = Math.floor(-PAD / chunkSize), max = Math.floor((chunkSize + PAD) / chunkSize);
  let bit = 0;
  for (let z = min; z <= max; z++) for (let x = min; x <= max; x++) {
    if (!x && !z) continue;
    if (mask === -1 || (mask & (1 << bit))) pages.set(`${chunkX + x}:${chunkZ + z}`, { x, z });
    bit++;
  }
  return { page, chunkSize, pad: PAD, pages, pageAt: (x, z) => pages.get(`${x}:${z}`) ?? null };
}
function reference({ page, chunkSize, pageAt }, lx, lz) {
  const chunkX = Math.floor(page.originX / chunkSize), chunkZ = Math.floor(page.originZ / chunkSize);
  const ox = Math.floor(lx / chunkSize), oz = Math.floor(lz / chunkSize);
  for (const [dx, dz] of [[ox, oz], [ox, 0], [0, oz]]) {
    const from = !dx && !dz ? page : pageAt?.(chunkX + dx, chunkZ + dz) ?? null;
    if (from) return { from, x: lx - dx * chunkSize, z: lz - dz * chunkSize };
  }
  return { from: page, x: lx, z: lz };
}
function visitBorders(n, visit) {
  for (let z = -PAD; z < n + PAD; z++) for (let x = -PAD; x < n + PAD; x++) {
    if (x < 0 || z < 0 || x >= n || z >= n) visit(x, z);
  }
  for (let z = -PAD; z <= n + PAD; z++) for (let x = -PAD; x <= n + PAD; x++) {
    if (x < 0 || z < 0 || x > n || z > n) visit(x === n ? x - 1e-9 : x, z === n ? z - 1e-9 : z);
  }
}

test('all 256 neighbour residency patterns retain page identity and coordinates', () => {
  for (let mask = 0; mask < 256; mask++) {
    const input = fixture(4, mask);
    const resolve = createTerrainBakeNeighborResolver(input);
    visitBorders(4, (x, z) => {
      const expected = reference(input, x, z), actual = resolve(x, z);
      assert.equal(actual.from, expected.from);
      assert.deepEqual(actual, expected);
    });
  }
});

test('small chunks spanning more than one neighbour retain exact resolution', () => {
  for (const n of [1, 2, 64]) for (const mask of [0, 0x55, -1]) {
    const input = fixture(n, mask, 4, -7);
    const resolve = createTerrainBakeNeighborResolver(input);
    visitBorders(n, (x, z) => assert.deepEqual(resolve(x, z), reference(input, x, z)));
  }
});

test('64-cell full-residency capture resolves 1064 border samples with eight page lookups', () => {
  const input = fixture(64, -1);
  let calls = 0, samples = 0;
  const counted = { ...input, pageAt: (x, z) => { calls++; return input.pageAt(x, z); } };
  const resolve = createTerrainBakeNeighborResolver(counted);
  visitBorders(64, (x, z) => { resolve(x, z); samples++; });
  assert.equal(samples, 1064);
  assert.equal(calls, 8);
  calls = 0;
  visitBorders(64, (x, z) => reference(counted, x, z));
  assert.equal(calls, 1064);
});

test('missing neighbours are cached only inside a single capture', () => {
  const input = fixture(64, 0);
  let calls = 0;
  const counted = { ...input, pageAt: (x, z) => { calls++; return input.pageAt(x, z); } };
  const first = createTerrainBakeNeighborResolver(counted);
  visitBorders(64, (x, z) => first(x, z));
  assert.equal(calls, 8);
  const replacement = { edited: true };
  input.pages.set('-3:3', replacement);
  assert.equal(createTerrainBakeNeighborResolver(counted)(-1, 0).from, replacement);
});

test('capture without neighbour provider keeps central page fallback', () => {
  const input = { ...fixture(4, 0), pageAt: null };
  const resolve = createTerrainBakeNeighborResolver(input);
  visitBorders(4, (x, z) => assert.deepEqual(resolve(x, z), reference(input, x, z)));
});
