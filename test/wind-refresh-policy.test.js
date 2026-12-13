import assert from 'node:assert/strict';
import test from 'node:test';
import { windRefreshRequired } from '../src/editor/weather/wind/windRefreshPolicy.js';

const published = Object.freeze({
  directionDegrees: 179.5, intensity: 1, gustThreshold: 0.48, gustPeak: 0.86,
  time: 10, fixedTime: false,
});
const refresh = changes => windRefreshRequired({ ...published, ...changes }, published);

test('first publication is urgent; ordinary time progression is scheduled', () => {
  assert.equal(windRefreshRequired(published, null), true);
  assert.equal(refresh({ time: 11 }), false);
});

test('direction changes use the shortest angular distance', () => {
  assert.equal(refresh({ directionDegrees: -179.5 }), false);
  assert.equal(refresh({ directionDegrees: 539.5 }), false);
  assert.equal(refresh({ directionDegrees: -176 }), true);
});

test('gust shape changes invalidate the field even at constant intensity', () => {
  assert.equal(refresh({ gustThreshold: 0.475, gustPeak: 0.865 }), false);
  assert.equal(refresh({ gustThreshold: 0.44 }), true);
  assert.equal(refresh({ gustPeak: 0.9 }), true);
  assert.equal(refresh({ intensity: 1.06 }), true);
});

test('fixed clock entry, seek and exit are urgent', () => {
  assert.equal(refresh({ fixedTime: true }), true);
  const fixed = { ...published, fixedTime: true };
  assert.equal(windRefreshRequired(fixed, fixed), false);
  assert.equal(windRefreshRequired({ ...fixed, time: 9 }, fixed), true);
  assert.equal(windRefreshRequired(published, fixed), true);
});
