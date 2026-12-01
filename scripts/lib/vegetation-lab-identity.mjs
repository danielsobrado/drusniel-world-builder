import { splitFoliageCalibration, resolveFoliageCalibration } from '../../src/editor/stylized/forest/foliageCalibrationParameters.js';
import { isDeepStrictEqual } from 'node:util';

import { FOLIAGE_VISUAL_KEYS, SURFACE_KEYS, normalizeFoliageVisualOverride } from '../../src/editor/stylized/forest/FoliageVisualParameters.js';

export function assertCaptureParameters(requested, actual) {
  const { calibration, rest } = requested === null ? { calibration: null, rest: null } : splitFoliageCalibration(requested);
  const expected = normalizeFoliageVisualOverride(rest);
  if (!actual || !isDeepStrictEqual(expected, actual.override) ||
      FOLIAGE_VISUAL_KEYS.some(key => !Number.isFinite(actual[key])) ||
      SURFACE_KEYS.some(key => actual[key] !== (expected?.[key] ?? 1)) ||
      !actual.calibrationConfigured || !isDeepStrictEqual(calibration, actual.calibrationOverride) ||
      !isDeepStrictEqual(resolveFoliageCalibration({...actual.calibrationConfigured, ...calibration}), actual.calibration)) {
    throw new Error('Capture parameters do not match the requested override.');
  }
}

export function assertCaptureIdentity(reference, state) {
  if (!Array.isArray(state.position) || state.position.length !== 3 ||
      !Array.isArray(state.quaternion) || state.quaternion.length !== 4 ||
      ![...state.position, ...state.quaternion, state.fov, state.clock?.hour].every(Number.isFinite) ||
      state.fov <= 0 || state.fov >= 180 || !state.placements ||
      !['tree', 'rock', 'bush'].every(key => Array.isArray(state.placements[key]))) {
    throw new Error('Incomplete capture identity.');
  }
  if (reference && (!isDeepStrictEqual(reference.sky, state.sky) ||
      !isDeepStrictEqual(reference.weather, state.weather))) {
    throw new Error('Capture lighting or weather changed.');
  }
}
