import assert from 'node:assert/strict';
import test from 'node:test';
import { addSwitchbacks } from '../src/editor/world/TrailSwitchbacks.js';

const OPTIONS = { metersPerCell: 2, targetGrade: 0.12, windowMeters: 256, corridorMeters: 48, minLegMeters: 24 };
// A straight 1024 m route east; flat for its first half, then a slope of 0.3 m/m.
const route = [{ x: 0, z: 0 }, { x: 256, z: 0 }, { x: 512, z: 0 }];
const sampleHeight = (x) => Math.max(0, x - 256) * 2 * 0.3;

function meters(points, from = 0, to = Infinity) {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (a.x >= from && b.x <= to) total += Math.hypot(b.x - a.x, b.z - a.z) * OPTIONS.metersPerCell;
  }
  return total;
}

test('a steep stretch zig-zags inside its corridor until its length holds the grade', () => {
  const result = addSwitchbacks(route, { ...OPTIONS, sampleHeight });
  assert.deepEqual(result[0], route[0]);
  assert.deepEqual(result.at(-1), route.at(-1));
  assert.ok(result.every((point) => Math.abs(point.z) * OPTIONS.metersPerCell <= OPTIONS.corridorMeters + 1e-9));
  // The flat half is untouched; the climbing half (153.6 m of rise) is at least rise / grade long.
  assert.equal(meters(result, 0, 256), 512);
  assert.ok(meters(result, 256, 512) >= 153.6 / OPTIONS.targetGrade);
  assert.deepEqual(addSwitchbacks(route, { ...OPTIONS, sampleHeight }), result);
});

test('gentle ground and a zero corridor leave the route alone', () => {
  assert.deepEqual(addSwitchbacks(route, { ...OPTIONS, sampleHeight: () => 0 }), route);
  assert.equal(addSwitchbacks(route, { ...OPTIONS, corridorMeters: 0, sampleHeight }), route);
});
