import assert from 'node:assert/strict';
import test from 'node:test';
import { OceanGeometryContactSampler } from '../src/editor/water/fft/OceanGeometryContactSampler.js';
import { oceanGeometrySpectrum, OCEAN_GEOMETRY_FIELD } from '../src/editor/water/fft/OceanGeometrySpectrum.js';
import { evolveSpectrum, synthesize2d } from '../src/editor/water/fft/OceanFourierReference.js';
import { packCascadeSpectra, resolveFftTopology, waterTimeTick, tickTimeSeconds } from '../src/editor/water/fft/OceanFftGpuLayout.js';
import { sampleRefinedOceanHeight, sampleOceanContactExposure } from '../src/editor/water/OceanMeshContact.js';
import { floatToHalf, halfToFloat } from '../src/editor/water/WaterField.js';
import { resolveOffshoreFft } from '../src/editor/water/fft/OceanFftConfig.js';
import { oceanShortGeometrySpacing } from '../src/editor/water/OceanMeshPolicy.js';

const size = 16, tile = 16, spacingMeters = 1;
const topology = resolveFftTopology({ size, tileSizes: [tile] });
const h0 = new Float64Array(2 * size * size);
h0[2 * 3] = 0.3; h0[2 * 6] = 0.15; h0[2 * (size + 2) + 1] = -0.2;
const spectra = [{ h0, cycles: new Float64Array(size * size).fill(5), tileSizeMeters: tile }];
const upload = packCascadeSpectra(spectra, topology);
const close = (a, b, tolerance = 1e-8) => assert.ok(Math.abs(a - b) <= tolerance, `${a} != ${b}`);

test('contact sampler matches filtered CPU DFT texel centres and periodic bilinear sampling', () => {
  const sampler = new OceanGeometryContactSampler();
  for (const time of [0, 3.7, 126, 0]) {
    const tick = waterTimeTick(time);
    sampler.update({ topology, upload, spacingMeters, tick });
    const evolved = evolveSpectrum(Float64Array.from(h0, Math.fround), { cycles: spectra[0].cycles, periodSeconds: 512 }, size, tickTimeSeconds(tick));
    const grid = synthesize2d(oceanGeometrySpectrum(evolved, size, tile, spacingMeters, OCEAN_GEOMETRY_FIELD.HEIGHT), size);
    const at = (x, z) => halfToFloat(floatToHalf(grid[2 * (((z + size) % size) * size + (x + size) % size)]));
    for (const [x, z] of [[0, 0], [3, 5], [15, 15]]) {
      close(sampler.sample(x + 0.5, z + 0.5), at(x, z), 0.001);
      close(sampler.sample(x + 1, z + 1), (at(x, z) + at(x + 1, z) + at(x, z + 1) + at(x + 1, z + 1)) / 4, 0.001);
      close(sampler.sample(x + 0.5 + tile * 250000, z + 0.5 - tile * 250000), sampler.sample(x + 0.5, z + 0.5));
    }
  }
  sampler.clear();
  assert.equal(sampler.sample(0, 0), 0);
});

test('interior fan interpolation reproduces affine height and clamps boundary cells', () => {
  const segments = 8, plane = (u, v) => 2 * u - 3 * v + 1;
  for (let i = 13; i < 87; i++) for (let j = 13; j < 87; j++) {
    close(sampleRefinedOceanHeight(i / 100, j / 100, segments, plane), plane(i / 100, j / 100));
  }
  for (const [u, v] of [[0, 0.5], [1, 0.5], [0.125, 0.5], [0.5, 0.875], [-1, 0.5]]) {
    assert.equal(sampleRefinedOceanHeight(u, v, segments, () => 1), 0);
  }
  const spike = (u, v) => u === 0.5625 && v === 0.5625 ? 1 : 0;
  close(sampleRefinedOceanHeight(0.5625, 0.5625, segments, spike), 1);
  close(sampleRefinedOceanHeight(0.53125, 0.53125, segments, spike), 0.5);
});

test('contact exposure interpolates the published appearance bytes', () => {
  const pixels = new Uint8Array(16);
  pixels[3] = 0; pixels[7] = 255; pixels[11] = 255; pixels[15] = 0;
  close(sampleOceanContactExposure(pixels, 1, 0.5, 0.5), 0.5);
  close(sampleOceanContactExposure(pixels, 1, 1, 1), 0);
});

test('candidate rejects horizontal chop and overly fine contact grids', () => {
  const fft = resolveOffshoreFft({ enabled: true, geometry: { enabled: true }, mesh: { enabled: true, shortWaveGeometry: true } });
  assert.equal(oceanShortGeometrySpacing(fft, 'high', 64, 64), null);
  assert.equal(oceanShortGeometrySpacing({ ...fft, geometry: { ...fft.geometry, horizontalChop: 1 } }, 'high', 64, 128), null);
  assert.ok(oceanShortGeometrySpacing(fft, 'high', 64, 128));
});

test('contact preparation is lazy, reuses layout, and invalidates coefficients on the same tick', () => {
  const sampler = new OceanGeometryContactSampler();
  const tick = waterTimeTick(3.7);
  sampler.update({ topology, upload, spacingMeters, tick });
  assert.equal(sampler.layers.length, 0, 'capture does not build contact modes');
  const first = sampler.sample(3.5, 5.5);
  const layout = sampler.layers;
  const next = { ...upload, h0: new Float32Array(upload.h0.length) };
  sampler.update({ topology, upload: next, spacingMeters, tick });
  assert.equal(sampler.layers, layout);
  assert.notEqual(first, 0);
  assert.equal(sampler.sample(3.5, 5.5), 0);
  assert.equal(sampler.layers, layout);
  sampler.update({ topology, upload, spacingMeters, tick });
  close(sampler.sample(3.5, 5.5), first);
});

test('contact bilinear sampling skips texels with zero interpolation weight', () => {
  const sampler = new OceanGeometryContactSampler();
  sampler.update({ topology, upload, spacingMeters, tick: waterTimeTick(3.7) });
  const original = sampler.texel.bind(sampler);
  let calls = 0;
  sampler.texel = (...args) => { calls++; return original(...args); };
  for (const [x, z, expected] of [[3.5, 5.5, 1], [4, 5.5, 2], [3.5, 6, 2], [4, 6, 4]]) {
    calls = 0;
    assert.ok(Number.isFinite(sampler.sample(x, z)));
    assert.equal(calls, expected);
  }
});
