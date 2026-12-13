import assert from 'node:assert/strict';
import test from 'node:test';
import { padTerrainMaterialBakeSource } from '../src/editor/materials/TerrainMaterialBakeSourcePad.js';
import { ENV_CHANNEL_COUNT } from '../src/editor/world/EnvironmentalField.js';

function page(n, x, z) {
  const seed = x * 53 + z * 79;
  const bytes = (length, salt) => Uint8Array.from({ length }, (_, i) => (seed + i * 11 + salt) & 255);
  const cells = n * n;
  return {
    originX: x * n, originZ: z * n,
    tiles: bytes(cells, 1), snowBiomeCover: bytes(cells, 2),
    aridEcotone: bytes(cells, 3), envField: bytes(cells * ENV_CHANNEL_COUNT, 4),
    tilePixels: bytes(cells * 4, 5), surfaceMaskPixels: bytes(cells * 4, 6),
    heights: Float32Array.from({ length: (n + 1) ** 2 }, (_, i) => Math.sin(i + seed) * 50),
  };
}
function fixture(n, mask) {
  const center = page(n, -2, 3), pages = new Map();
  let bit = 0;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dz) continue;
    if (mask & (1 << bit)) {
      const neighbor = page(n, -2 + dx, 3 + dz);
      if (bit % 2 === 0) delete neighbor.envField;
      if (bit % 3 === 0) delete neighbor.aridEcotone;
      pages.set(`${-2 + dx}:${3 + dz}`, neighbor);
    }
    bit++;
  }
  return { page: center, chunkSize: n, pageAt: (x, z) => pages.get(`${x}:${z}`) ?? null };
}

test('all padded channels and height bytes match control for every neighbour mask', () => {
  for (let mask = 0; mask < 256; mask++) {
    const input = fixture(4, mask);
    const control = padTerrainMaterialBakeSource(input);
    const candidate = padTerrainMaterialBakeSource({ ...input, memoizeNeighbors: true });
    assert.deepEqual(candidate, control, `residency mask ${mask}`);
    assert.deepEqual(new Uint8Array(candidate.heights.buffer), new Uint8Array(control.heights.buffer));
  }
});

test('normal-sized padded source matches control with optional channels', () => {
  for (const mask of [0, 0x55, 0xff]) {
    const input = fixture(64, mask);
    assert.deepEqual(padTerrainMaterialBakeSource({ ...input, memoizeNeighbors: true }), padTerrainMaterialBakeSource(input));
    delete input.page.envField;
    delete input.page.aridEcotone;
    assert.deepEqual(padTerrainMaterialBakeSource({ ...input, memoizeNeighbors: true }), padTerrainMaterialBakeSource(input));
  }
});
