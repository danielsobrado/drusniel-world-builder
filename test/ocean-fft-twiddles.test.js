import assert from 'node:assert/strict';
import test from 'node:test';
import { createOceanFftTwiddles } from '../src/editor/water/fft/OceanFftTwiddles.js';
import { TAU } from '../src/editor/water/fft/OceanFftConstants.js';

test('one positive-sign f32 table addresses every Stockham stage without rounding the index', () => {
  for (const size of [8, 16, 32, 64, 128, 256]) {
    const roots = createOceanFftTwiddles(size);
    assert.equal(roots.length, 2 * size);
    for (let sub = 2; sub <= size; sub *= 2) {
      for (let i = 0; i < size; i++) {
        const index = (i % sub) * (size / sub);
        assert.ok(Number.isInteger(index) && index >= 0 && index < size);
        const angle = TAU * (i % sub) / sub;
        assert.equal(roots[2 * index], Math.fround(Math.cos(angle)));
        assert.equal(roots[2 * index + 1], Math.fround(Math.sin(angle)));
        assert.ok(Math.abs(Math.hypot(roots[2 * index], roots[2 * index + 1]) - 1) < 1e-7);
      }
    }
  }
  assert.throws(() => createOceanFftTwiddles(96), RangeError);
});
