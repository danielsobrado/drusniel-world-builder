import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SEA_SWELL_COMPONENTS, SEA_SWELL_MODULATORS, SEA_SWELL_PHASE_COUNT,
  sampleSeaSwellCpu, seaSwellModulation, seaSwellPhaseOrigin, seaWaveShape,
} from '../src/editor/water/SeaSwell.js';

const TAU = Math.PI * 2;
const wrap = (v) => ((v % TAU) + TAU) % TAU;

/** The shader's path: chunk-centre origins plus a small local offset, as float math would add them. */
function shaderHeight(cx, cz, lx, lz, time, sharpness) {
  const origin = seaSwellPhaseOrigin(cx, cz);
  const n = SEA_SWELL_COMPONENTS.length;
  const mods = SEA_SWELL_MODULATORS.map((m, i) => origin[n + i] + lx * m.kx + lz * m.kz + wrap(time * m.angularSpeed));
  let h = 0, w = 0;
  SEA_SWELL_COMPONENTS.forEach((wave, i) => {
    const { envelope, warp } = seaSwellModulation(i, mods);
    const phase = origin[i] + (lx * wave.x + lz * wave.z) * wave.waveNumber + wrap(time * wave.angularSpeed) + warp;
    h += wave.weight * envelope * seaWaveShape(phase, sharpness);
    w += wave.weight * envelope;
  });
  return h / w;
}

test('a chunk origin carries every component and modulator phase', () => {
  assert.equal(seaSwellPhaseOrigin(0, 0).length, SEA_SWELL_PHASE_COUNT);
});

test('the CPU twin agrees with the chunk-relative shader path far from the origin', () => {
  for (const [cx, cz] of [[0, 0], [1_250_000, -730_000], [-2077, 1731]]) {
    for (const [lx, lz] of [[0, 0], [31.5, -12.25], [-60, 60]]) {
      const cpu = sampleSeaSwellCpu(cx + lx, cz + lz, 37.5, 0.15);
      assert.ok(Math.abs(cpu - shaderHeight(cx, cz, lx, lz, 37.5, 0.15)) < 1e-6, `${cx},${cz} +${lx},${lz}`);
    }
  }
});

test('crest height stays normalised, so whitecap thresholds and the horizon rim hold', () => {
  let max = -Infinity;
  for (let i = 0; i < 4000; i += 1) max = Math.max(max, sampleSeaSwellCpu(i * 7.3, i * -3.1, i * 0.37, 0.15));
  assert.ok(max <= 1.001 && max > 0.8, `max ${max}`);
});

test('crest spacing of the dominant swell varies across the sea instead of repeating', () => {
  const wave = SEA_SWELL_COMPONENTS[0];
  // Successive crests of the dominant component along its travel direction, through the warped phase.
  const spacings = [];
  let previous = null;
  for (let s = 0; s < 3000; s += 0.25) {
    const x = wave.x * s, z = wave.z * s;
    const mods = SEA_SWELL_MODULATORS.map((m) => x * m.kx + z * m.kz);
    const phase = s * wave.waveNumber + wave.phase + seaSwellModulation(0, mods).warp;
    const crest = Math.floor((phase - Math.PI / 2) / TAU);
    if (previous !== null && crest !== previous) spacings.push(s);
    previous = crest;
  }
  const gaps = spacings.slice(1).map((s, i) => s - spacings[i]);
  assert.ok(Math.min(...gaps) < wave.wavelength * 0.85 && Math.max(...gaps) > wave.wavelength * 1.15,
    `gaps ${Math.min(...gaps)}..${Math.max(...gaps)}`);
});
