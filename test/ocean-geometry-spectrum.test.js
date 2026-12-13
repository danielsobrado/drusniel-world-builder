import assert from 'node:assert/strict';
import test from 'node:test';
import { OCEAN_GEOMETRY_FIELD as F, oceanGeometryBandWeight, oceanGeometrySpectrum } from '../src/editor/water/fft/OceanGeometrySpectrum.js';
import { packedSlopeSpectrum, synthesize2d } from '../src/editor/water/fft/OceanFourierReference.js';

const size = 16, tile = 16, spacing = 1;
const tau = 2 * Math.PI;
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);
const mode = (p, q = 0) => {
  const values = new Float64Array(2 * size * size);
  values[2 * (q * size + p)] = 0.5;
  values[2 * (((size - q) % size) * size + (size - p) % size)] = 0.5;
  return values;
};
const filter = (values, field = F.HEIGHT, step = spacing) => oceanGeometrySpectrum(values, size, tile, step, field);

test('geometry band preserves four-sample waves and rejects Nyquist with a smooth transition', () => {
  close(oceanGeometryBandWeight(tau / 4, spacing), 1);
  close(oceanGeometryBandWeight(tau * 0.375, spacing), 0.5);
  close(oceanGeometryBandWeight(tau / 2, spacing), 0);
  close(oceanGeometryBandWeight(tau, spacing), 0);
  close(oceanGeometryBandWeight(tau / 2, spacing / 2), 1);
  assert.throws(() => oceanGeometryBandWeight(tau, 0));
  assert.throws(() => oceanGeometryBandWeight(NaN, 1));
  assert.throws(() => oceanGeometryBandWeight(-1, 1));
});

test('filter respects radial frequency and suppresses DC and FFT Nyquist lines', () => {
  assert.deepEqual(filter(mode(4)), mode(4));
  close(filter(mode(6))[12], 0.25);
  for (const values of [mode(6, 6), mode(0), mode(8), mode(1, 8)]) {
    assert.ok(filter(values).every(v => v === 0));
  }
  assert.ok(filter(mode(8), F.HEIGHT, 0.1).every(v => v === 0));
});

test('geometry height remains real and its gradient has the same spectral transfer', () => {
  const source = mode(6), band = filter(source);
  const height = synthesize2d(band, size);
  const slope = synthesize2d(filter(source, F.SLOPE), size);
  for (let x = 0; x < size; x++) {
    const phase = tau * 6 * x / tile;
    close(height[2 * x], 0.5 * Math.cos(phase));
    close(height[2 * x + 1], 0);
    close(slope[2 * x], -0.5 * tau * 6 / tile * Math.sin(phase));
    close(slope[2 * x + 1], 0);
  }
  const originalSlope = packedSlopeSpectrum(source, size, tile);
  const retainedSlope = filter(source, F.SLOPE);
  originalSlope.forEach((value, i) => close(retainedSlope[i], value * 0.5));
  assert.deepEqual(source, mode(6));
});

test('finer mesh admits more modes without changing the source spectrum', () => {
  const source = mode(6);
  assert.deepEqual(filter(source, F.HEIGHT, 0.5), source);
  assert.ok(filter(source, F.HEIGHT, 2).every(v => v === 0));
  assert.throws(() => filter(source, 'invalid'));
  assert.throws(() => filter(new Float64Array(4)));
});
