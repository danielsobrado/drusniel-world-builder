import assert from 'node:assert/strict';
import test from 'node:test';
import { waterDistanceSource } from '../src/editor/materials/TerrainBakeWaterDistance.js';
import { terrainBakeSourceBytes } from '../src/editor/materials/TerrainBakeSourceBytes.js';

test('uniform and mixed water masks preserve every distance value', () => {
  for (const size of [1, 4, 17, 72]) {
    for (const kind of ['dry', 'wet', 'mixed']) {
      const mask = Uint8Array.from({ length: size ** 2 }, (_, i) => kind === 'dry' ? 0 : kind === 'wet' ? 127 : i % 3 === 0 ? 1 : 0);
      const source = { waterHaloPixels: mask, waterHaloRadius: 0, waterHaloSize: size };
      const a = waterDistanceSource(source, size), b = waterDistanceSource(source, size, true);
      assert.deepEqual(b.distance, a.distance);
      const uniform = mask.every(v => v > 0) || mask.every(v => v === 0);
      assert.equal(b.skippedRelaxationCells, uniform ? size ** 2 * 2 : 0);
    }
  }
});

test('padded central-water fallback exactly matches the legacy unpadded mask', () => {
  for (const n of [1, 4, 64]) {
    const pad = 2, size = n + pad * 2;
    const central = new Uint8Array(n ** 2 * 4), padded = new Uint8Array(size ** 2 * 4).fill(255);
    for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
      const v = (x + z) % 4 === 0 ? 1 : 0;
      central[(z * n + x) * 4 + 2] = v;
      padded[((z + pad) * size + x + pad) * 4 + 2] = v;
    }
    const source = { padded: { pad, size, surfaceMaskPixels: padded } };
    assert.deepEqual(waterDistanceSource(source, n), waterDistanceSource({ surfaceMaskPixels: central }, n));
  }
});

test('snapshot payload counts typed views only, including padded arrays', () => {
  assert.equal(terrainBakeSourceBytes(null), 0);
  assert.equal(terrainBakeSourceBytes({ originX: 2, heights: new Float32Array(4), padded: { pad: 2, mask: new Uint8Array(8) }, canopy: null }), 24);
});
