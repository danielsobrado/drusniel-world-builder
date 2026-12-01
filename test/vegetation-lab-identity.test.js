import { normalizeFoliageVisualOverride } from '../src/editor/stylized/forest/FoliageVisualParameters.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { assertCaptureIdentity, assertCaptureParameters } from '../scripts/lib/vegetation-lab-identity.mjs';

const state = () => ({ position: [0, 2, 0], quaternion: [0, 0, 0, 1], fov: 60,
  clock: { hour: 12 }, placements: { tree: [], rock: [], bush: [] }, sky: 'day', weather: { mode: 'off' } });

test('capture identity rejects missing and nonfinite camera data', () => {
  assert.doesNotThrow(() => assertCaptureIdentity(null, state()));
  assert.throws(() => assertCaptureIdentity(null, { ...state(), fov: NaN }));
  assert.throws(() => assertCaptureIdentity(null, { ...state(), position: [0, 2] }));
});

test('capture identity rejects lighting and weather changes', () => {
  assert.throws(() => assertCaptureIdentity(state(), { ...state(), sky: 'night' }));
  assert.throws(() => assertCaptureIdentity(state(), { ...state(), weather: { mode: 'rain' } }));
});

test('capture parameters require normalized requested values and finite effective values', () => {
  const override = normalizeFoliageVisualOverride({ transmission: 1.4 });
  const actual = { ...override, override, transmission: .4, sharedFill: .3, airReach: 1 };
  assert.doesNotThrow(() => assertCaptureParameters({ transmission: 1.4 }, actual));
  assert.throws(() => assertCaptureParameters(null, actual));
  assert.throws(() => assertCaptureParameters({ transmission: 1.4 }, { ...actual, airReach: NaN }));
});

test('rejects unapplied surface uniform and incomplete restoration', () => {
  const override = normalizeFoliageVisualOverride({ crownFill: 1.5 });
  const actual = { ...override, override };
  assert.doesNotThrow(() => assertCaptureParameters({ crownFill: 1.5 }, actual));
  assert.throws(() => assertCaptureParameters({ crownFill: 1.5 }, { ...actual, crownFill: 1 }));
  const restored = { ...normalizeFoliageVisualOverride({}), override: null };
  assert.doesNotThrow(() => assertCaptureParameters(null, restored));
  assert.throws(() => assertCaptureParameters(null, { ...restored, crownBounce: 1.5 }));
});
