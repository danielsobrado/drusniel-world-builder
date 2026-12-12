import assert from 'node:assert/strict';
import test from 'node:test';
import { effectiveOceanSwellChop, invertSwellChop, OCEAN_SWELL_CHOP_DEFAULTS } from '../src/editor/water/OceanSwellChop.js';

const settings = { ...OCEAN_SWELL_CHOP_DEFAULTS, horizontalChop: 2 };
const modes = [{ waveNumber: 0.12 }, { waveNumber: 0.06 }];

test('chop is bounded by both total amplitude and spatial gradient', () => {
  for (const amplitudes of [[0, 0], [1, 2], [30, 80]]) {
    const gain = effectiveOceanSwellChop(modes, amplitudes, settings);
    assert.ok(gain >= 0 && gain <= 2);
    assert.ok(gain * (amplitudes[0] + amplitudes[1]) <= settings.horizontalMaxMeters + 1e-12);
    assert.ok(gain * (0.12 * amplitudes[0] + 0.06 * amplitudes[1]) <= settings.horizontalMaxGradient + 1e-12);
  }
  assert.equal(effectiveOceanSwellChop(modes, [1, 2], OCEAN_SWELL_CHOP_DEFAULTS), 0);
});

test('inverse recovers material coordinates across a variable geographic envelope', () => {
  const sample = (u, v) => {
    const weight = Math.max(0, Math.min(1, (u - 20) / 16));
    return { dx: Math.cos(u * 0.1) * weight, dz: Math.sin(v * 0.08) * weight, geography: weight };
  };
  for (const u of [0, 20, 25, 30, 36, 100, -4_226_432, 4_226_496]) {
    const v = 12.5, field = sample(u, v);
    const result = invertSwellChop(u + field.dx, v + field.dz, sample);
    assert.ok(result);
    assert.ok(Math.hypot(result.x - u, result.z - v) < 0.0002);
  }
});

test('inverse fails safely on invalid or nonconvergent input', () => {
  assert.equal(invertSwellChop(0, 0, () => null), null);
  assert.equal(invertSwellChop(0, 0, () => ({ dx: NaN, dz: 0 })), null);
  assert.equal(invertSwellChop(1, 0, u => ({ dx: u * 2, dz: 0 })), null);
});
