import { BASELINE_FOLIAGE_CALIBRATION } from '../src/editor/stylized/forest/foliageCalibrationParameters.js';
import { normalizeFoliageVisualOverride } from '../src/editor/stylized/forest/FoliageVisualParameters.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { assertCaptureIdentity, assertCaptureParameters } from '../scripts/lib/vegetation-lab-identity.mjs';

const calibration = { calibrationConfigured: BASELINE_FOLIAGE_CALIBRATION, calibration: BASELINE_FOLIAGE_CALIBRATION, calibrationOverride: {} };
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
  const actual = { ...calibration, ...override, override, transmission: .4, sharedFill: .3, airReach: 1 };
  assert.doesNotThrow(() => assertCaptureParameters({ transmission: 1.4 }, actual));
  assert.throws(() => assertCaptureParameters(null, actual));
  assert.throws(() => assertCaptureParameters({ transmission: 1.4 }, { ...actual, airReach: NaN }));
});

test('rejects unapplied surface uniform and incomplete restoration', () => {
  const override = normalizeFoliageVisualOverride({ crownFill: 1.5 });
  const actual = { ...calibration, ...override, override };
  assert.doesNotThrow(() => assertCaptureParameters({ crownFill: 1.5 }, actual));
  assert.throws(() => assertCaptureParameters({ crownFill: 1.5 }, { ...actual, crownFill: 1 }));
  const restored = { ...calibration, ...normalizeFoliageVisualOverride({}), override: null, calibrationOverride: null };
  assert.doesNotThrow(() => assertCaptureParameters(null, restored));
  assert.throws(() => assertCaptureParameters(null, { ...restored, crownBounce: 1.5 }));
});

test('absolute calibration verifies applied and restored configured values', () => {
  const configured = { ...BASELINE_FOLIAGE_CALIBRATION, canopyExposure: 2.8 };
  const override = normalizeFoliageVisualOverride({ crownFill: 1.2 });
  const actual = { ...override, override, calibrationConfigured: configured,
    calibrationOverride: { canopyPigment: 0.35 }, calibration: { ...configured, canopyPigment: 0.35 } };
  const requested = { crownFill: 1.2, canopyPigment: 0.35 };
  assert.doesNotThrow(() => assertCaptureParameters(requested, actual));
  assert.throws(() => assertCaptureParameters(requested, { ...actual, calibration: configured }));
  const restored = { ...normalizeFoliageVisualOverride({}), override: null, calibrationConfigured: configured,
    calibrationOverride: null, calibration: configured };
  assert.doesNotThrow(() => assertCaptureParameters(null, restored));
});
