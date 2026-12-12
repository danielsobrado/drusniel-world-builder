import assert from 'node:assert/strict';
import test from 'node:test';
import { DISPLACEMENT_FIELD, displacementJacobian, oceanDisplacementSpectrum } from '../src/editor/water/fft/OceanDisplacementReference.js';
import { invertOceanSurface } from '../src/editor/water/fft/OceanSurfaceInverse.js';
import { synthesize2d } from '../src/editor/water/fft/OceanFourierReference.js';

const close = (actual, expected, tolerance = 1e-10) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);
const size = 8, tile = 16, k = 2 * Math.PI / tile;

test('a cosine crest compresses the horizontal material grid', () => {
  const spectrum = new Float64Array(2 * size * size);
  spectrum[2] = spectrum[2 * (size - 1)] = 0.5;
  const transform = (field) => synthesize2d(oceanDisplacementSpectrum(spectrum, size, tile, field), size);
  const displacement = transform(DISPLACEMENT_FIELD.DISPLACEMENT);
  const diagonal = transform(DISPLACEMENT_FIELD.GRADIENT_DIAGONAL);
  const cross = transform(DISPLACEMENT_FIELD.GRADIENT_CROSS);
  for (let x = 0; x < size; x++) {
    const phase = 2 * Math.PI * x / size;
    close(displacement[2 * x], -Math.sin(phase));
    close(displacement[2 * x + 1], 0);
    close(diagonal[2 * x], -k * Math.cos(phase));
    close(diagonal[2 * x + 1], 0);
    close(cross[2 * x], 0);
  }
  close(displacementJacobian({ xx: diagonal[0], xz: 0, zz: 0 }), 1 - k);
});

test('diagonal modes give matching mixed derivatives', () => {
  const spectrum = new Float64Array(2 * size * size);
  spectrum[2 * (size + 1)] = spectrum[2 * (size * size - 1)] = 0.5;
  const result = synthesize2d(oceanDisplacementSpectrum(spectrum, size, tile, DISPLACEMENT_FIELD.GRADIENT_CROSS), size);
  close(result[0], -k / Math.sqrt(2));
  close(result[1], 0);
});

test('DC and Nyquist lines do not generate horizontal displacement or gradients', () => {
  const spectrum = new Float64Array(2 * size * size);
  spectrum[0] = spectrum[size] = spectrum[size * size] = 4;
  for (const field of Object.values(DISPLACEMENT_FIELD)) {
    assert.ok(oceanDisplacementSpectrum(spectrum, size, tile, field).every(value => value === 0));
  }
});

test('bounded inverse recovers material coordinates and rejects folding', () => {
  const sample = (u, v) => ({
    dx: -Math.sin(k * u), dz: 0, xx: -k * Math.cos(k * u),
    xz: 0, zz: 0, height: Math.cos(k * u) + v,
  });
  const u = 2.3, v = 1.7, field = sample(u, v);
  const result = invertOceanSurface({ x: u + field.dx, z: v, sample });
  assert.ok(result);
  close(result.x, u, 1e-3);
  close(result.z, v, 1e-3);
  close(result.height, field.height, 1e-3);
  assert.equal(invertOceanSurface({ x: 0, z: 0, sample: () => ({ ...sample(0, 0), xx: -1 }) }), null);
});
