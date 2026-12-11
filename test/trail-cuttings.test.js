import assert from 'node:assert/strict';
import test from 'node:test';

import { deepenCuttings } from '../src/editor/world/TrailCuttings.js';

const run = (ideal, clamped, ground, maxRunSamples = 4) => {
  const bed = Float64Array.from(clamped);
  const cuttings = deepenCuttings({ ideal: Float64Array.from(ideal), clamped: bed, ground: Float64Array.from(ground), maxCutMeters: 20, maxRunSamples });
  return { bed: [...bed], cuttings };
};

test('a short spur held up by the cut limit is cut down to the profile', () => {
  // Ground 30 m over two samples; profile wants 5 m, the 10 m cut limit held 20 m.
  const { bed, cuttings } = run([0, 5, 5, 0], [0, 20, 20, 0], [0, 30, 30, 0]);
  assert.deepEqual(bed, [0, 10, 10, 0], 'no deeper than 20 m below the ground');
  assert.deepEqual(cuttings, [[1, 2]]);
});

test('a cutting never goes below the grade-held profile', () => {
  const { bed } = run([0, 15, 15, 0], [0, 20, 20, 0], [0, 30, 30, 0]);
  assert.deepEqual(bed, [0, 15, 15, 0]);
});

test('a long ridge is left to switchbacks, and fill-limited ravines are untouched', () => {
  const ridge = run([0, 5, 5, 5, 0], [0, 20, 20, 20, 0], [0, 30, 30, 30, 0], 2);
  assert.deepEqual(ridge.bed, [0, 20, 20, 20, 0]);
  assert.deepEqual(ridge.cuttings, []);
  const ravine = run([10, 10, 10], [10, 4, 10], [10, 0, 10]);
  assert.deepEqual(ravine.bed, [10, 4, 10]);
});
