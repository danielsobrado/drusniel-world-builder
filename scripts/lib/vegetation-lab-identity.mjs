import { isDeepStrictEqual } from 'node:util';

const KEYS = ['transmission', 'sharedFill', 'airReach'];

export function assertCaptureParameters(requested, actual) {
  const expected = requested === null ? null : Object.fromEntries(KEYS.map(key => [key, requested[key] ?? 1]));
  if (!actual || !isDeepStrictEqual(expected, actual.override) ||
      KEYS.some(key => !Number.isFinite(actual[key]))) {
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
