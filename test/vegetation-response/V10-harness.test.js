import assert from 'node:assert/strict';
import test from 'node:test';

import { FIXTURE_LAYOUT, FIXTURE_SUNS, groundLabel, groundLabelGrid, rayHitsBox, sunBlocked } from '../../scripts/lib/vegetation-response/fixtureScene.mjs';
import { MOTION_CLIPS, clipSchedule, edgeContrast, jitterReference, scoreClip, temporalError } from '../../scripts/lib/vegetation-response/motionClips.mjs';

test('fixture layout follows the plan: roof centred (-3,3,0), wall on its west edge, canopy at 8 m', () => {
  const { roof, wall, canopy } = FIXTURE_LAYOUT;
  assert.deepEqual([(roof.min[0] + roof.max[0]) / 2, roof.min[1], (roof.min[2] + roof.max[2]) / 2], [-3, 3, 0]);
  assert.equal(roof.max[0] - roof.min[0], 4);
  assert.equal(wall.max[0], roof.min[0]);
  assert.equal(wall.max[1] - wall.min[1], 3);
  assert.equal(canopy.centre[1], 8);
  for (const sun of Object.values(FIXTURE_SUNS)) assert.ok(Math.abs(Math.hypot(...sun) - 1) < 1e-12);
});

test('ray/box: hits in front, misses beside and behind', () => {
  const box = { min: [-1, -1, -1], max: [1, 1, 1] };
  assert.equal(rayHitsBox([0, -5, 0], [0, 1, 0], box), true);
  assert.equal(rayHitsBox([3, -5, 0], [0, 1, 0], box), false);
  assert.equal(rayHitsBox([0, 5, 0], [0, 1, 0], box), false);
});

test('the roof shades the ground offset away from the sun, and the open patch stays clear', () => {
  const sun = FIXTURE_SUNS.east;
  // Shadow of the roof (y=3) lands offset by -3*sun.xz/sun.y from (-3, 0).
  const t = 3 / sun[1];
  assert.equal(sunBlocked([-3 - sun[0] * t, 0, -sun[2] * t], sun), true);
  // Low east sun: the open patch's sun ray leaves the 12 m canopy (x = 3 + 0.6·8 = 7.8): a bright gap.
  assert.equal(groundLabel(3, 0, sun), 'clear');
  // West sun: the same patch sees the sun through the canopy only.
  assert.equal(groundLabel(3, 0, FIXTURE_SUNS.west), 'leaf');
  assert.equal(groundLabel(11.5, 11.5, sun), 'clear');
});

test('every label region is populated, and the edge band is excluded', () => {
  for (const sun of Object.values(FIXTURE_SUNS)) {
    const grid = groundLabelGrid(sun);
    for (const label of ['opaque', 'leaf', 'clear', 'edge']) assert.ok(grid.counts[label] > 0, `${label} empty`);
    assert.ok(grid.counts.edge < grid.counts.clear);
  }
});

test('clip schedules: pan 30 degrees, turn 180 over 30 frames, rebase at frame 60, LOD crosses ±5 m', () => {
  assert.deepEqual([...MOTION_CLIPS], ['calm', 'gust', 'pan', 'turn', 'rebase', 'lodTransition']);
  const pan = clipSchedule('pan');
  assert.ok(Math.abs(pan.at(-1).yaw - Math.PI / 6) < 1e-12);
  const turn = clipSchedule('turn');
  assert.ok(Math.abs(turn[29].yaw - Math.PI) < 1e-12 && turn[30].yaw === Math.PI);
  assert.deepEqual(clipSchedule('rebase').filter(f => f.rebase).map(f => f.frame), [60]);
  const lod = clipSchedule('lodTransition', { lodBandMetres: 50 });
  assert.equal(lod[0].advance, 45); assert.equal(lod.at(-1).advance, 55);
  assert.equal(clipSchedule('calm')[10].wind, 0);
  assert.throws(() => clipSchedule('dance'));
});

test('temporal error is zero against itself and grows with flicker; masks select pixels', () => {
  const frames = [new Float32Array([0, 0, 0]), new Float32Array([0.5, 0, 0]), new Float32Array([0, 0, 0])];
  const steady = [new Float32Array(3), new Float32Array(3), new Float32Array(3)];
  const all = frames.map(() => [true, true, true]);
  assert.equal(temporalError(steady, steady, all), 0);
  assert.ok(temporalError(frames, steady, all) >= 0.5);
  const none = frames.map(() => [false, true, true]);
  assert.equal(temporalError(frames, steady, none), 0);
  assert.deepEqual([...jitterReference([new Float32Array([0, 1]), new Float32Array([1, 1])])], [0.5, 1]);
});

test('edge contrast reads only reference edges, and scoring separates gain, noise and regression', () => {
  const ref = new Float32Array([0, 1, 0, 0]);
  assert.ok(edgeContrast(ref, ref, 2) > 0);
  const base = { error: 0.1, edge: 1 };
  assert.equal(scoreClip({ control: base, candidate: { error: 0.08, edge: 0.98 }, noise: 0.005 }).verdict, 'PASS');
  assert.equal(scoreClip({ control: base, candidate: { error: 0.097, edge: 1 }, noise: 0.005 }).verdict, 'NO_GAIN');
  assert.equal(scoreClip({ control: base, candidate: { error: 0.12, edge: 1 }, noise: 0.005 }).verdict, 'FAILED');
  assert.equal(scoreClip({ control: base, candidate: { error: 0.05, edge: 0.9 }, noise: 0.005 }).verdict, 'FAILED');
  assert.equal(scoreClip({ control: { error: 0.004, edge: 1 }, candidate: { error: 0.001, edge: 1 }, noise: 0.005 }).verdict, 'NO_GAIN');
  assert.equal(scoreClip({ control: { error: 0, edge: 1 }, candidate: base, noise: 0 }).verdict, 'INVALID');
});

test('temporal ranks match a full sort, including ties, high dynamic range and sparse masks', () => {
  const values = Array.from({ length: 2048 }, (_, i) => (i % 7 ? Math.abs(Math.sin(i)) * 2 ** (i % 36 - 20) : .125));
  values.push(Number.MIN_VALUE, 0, 1 + Number.EPSILON, 1, 1 - Number.EPSILON);
  const zero = values.map(() => 0);
  const a = values.map((_, i) => i % 3 === 0);
  const b = values.map((_, i) => i % 4 === 0);
  const sorted = values.filter((_, i) => a[i] || b[i]).sort((x, y) => x - y);
  for (const percentile of [.01, 1, 25, 50, 90, 95, 99, 100]) {
    const actual = temporalError([zero, values], [zero, zero], [a, b], { percentile });
    assert.equal(actual, sorted[Math.ceil(sorted.length * percentile / 100) - 1]);
  }
});

test('motion evidence cannot pass on corrupt samples, degenerate edges or invalid noise', () => {
  const control = { edge: 1, error: .1 }, candidate = { edge: .99, error: .05 };
  for (const patch of [{ noise: -1 }, { noise: NaN }, { control: { ...control, edge: 0 } },
    { candidate: { ...candidate, error: -1 } }, { control: null }]) {
    assert.equal(scoreClip({ control, candidate, noise: 0, ...patch }).verdict, 'INVALID');
  }
  assert.throws(() => jitterReference([[1], [1, 2]]));
  assert.throws(() => temporalError([[1], [1, 2]], [[1], [1]], [[true], [true]]));
  assert.ok(Number.isNaN(temporalError([[1], [NaN]], [[1], [1]], [[true], [true]])));
  assert.ok(Number.isNaN(temporalError([[1], [1]], [[1], [1]], [[false], [false]])));
});

test('the return LOD clip crosses the same band in the opposite direction', () => {
  const reverse = clipSchedule('lodTransition', { lodBandMetres: 50, reverse: true });
  assert.equal(reverse[0].advance, 55);
  assert.equal(reverse.at(-1).advance, 45);
});
