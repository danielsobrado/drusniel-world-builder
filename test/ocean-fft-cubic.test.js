import assert from 'node:assert/strict';
import test from 'node:test';
import { cubicWeights, cubicSamplePeriodic, cubicVarianceCoefficients, resolveOceanFftReconstruction } from '../src/editor/water/fft/OceanFftCubic.js';

test('cubic weights are nonnegative, normalized and match at lattice boundaries', () => {
  for (let i = 0; i <= 100; i++) {
    const w = cubicWeights(i / 100);
    assert.ok(w.every(v => v >= 0));
    assert.ok(Math.abs(w.reduce((a, b) => a + b, 0) - 1) < 1e-12);
  }
  assert.deepEqual(cubicWeights(0).slice(0, 3), cubicWeights(1).slice(1));
  assert.equal(resolveOceanFftReconstruction().enabled, false);
  assert.throws(() => resolveOceanFftReconstruction({ fadeFootprintTexels: 2 }));
});

test('periodic cubic preserves constants and wraps without a discontinuity', () => {
  const size = 8;
  const flat = Float64Array.from({ length: size * size * 2 }, (_, i) => i % 2 ? -2 : 3);
  for (const [u, v] of [[0, 0], [-4.3, 5.2], [0.98, 1.01]]) {
    const result = cubicSamplePeriodic(flat, size, u, v);
    assert.ok(Math.abs(result[0] - 3) < 1e-12 && Math.abs(result[1] + 2) < 1e-12);
  }
  const data = Float64Array.from({ length: size * size * 2 }, (_, i) => Math.sin(i));
  for (const v of [0, 0.3, 0.95]) {
    const a = cubicSamplePeriodic(data, size, -1e-8, v);
    const b = cubicSamplePeriodic(data, size, 1 - 1e-8, v);
    assert.ok(a.every((value, i) => Math.abs(value - b[i]) < 1e-12));
  }
});

test('cubic energy loss is finite, nonnegative and increases with reconstruction weight', () => {
  const size = 8, power = new Float64Array(size * size);
  power[3 * size + 2] = 1;
  const [a, b] = cubicVarianceCoefficients({ size, deltaK: 1, power });
  let prior = 0;
  for (let i = 0; i <= 100; i++) {
    const q = i / 100, loss = q * (a - q * b);
    assert.ok(loss >= prior - 1e-12 && loss <= 13);
    prior = loss;
  }
  assert.ok(prior > 0);
  assert.deepEqual(cubicVarianceCoefficients({ size, deltaK: 1, power: new Float64Array(size * size) }), [0, 0]);
});
