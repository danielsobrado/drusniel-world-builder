import assert from 'node:assert/strict';
import test from 'node:test';
import { constructionPathSegmentIds, normalizeConstructionRecord } from '../src/editor/construction/ConstructionSchema.js';
import { createCubicBezierPathFromStroke, sampleCubicBezierPath } from '../src/editor/construction/curve/CubicBezierPath.js';
import { createCurveArcTable } from '../src/editor/construction/masonry/CurveArcTable.js';
import { applyTopEdit } from '../src/editor/construction/masonry/WallTopEdit.js';
import { planConstruction } from '../src/editor/construction/planning/ConstructionPlanner.js';

const LENGTH = 24;

function raisedWall(style, { centre, step, radius }) {
  const wall = normalizeConstructionRecord({
    version: 1,
    id: 'peak',
    revision: 1,
    seed: 1,
    kind: 'wall',
    style: { key: 'coursed-rubble', version: 1 },
    dimensions: { height: 2.2, thickness: 0.8 },
    path: createCubicBezierPathFromStroke([[0, 0], [LENGTH / 3, 0], [LENGTH * 2 / 3, 0], [LENGTH, 0]], { simplifyTolerance: 0.01 }),
    features: [],
    top: { style, base: 2.2, profile: [] },
  });
  const arcTable = createCurveArcTable(sampleCubicBezierPath(wall.path));
  const top = applyTopEdit(wall, arcTable, { centre, direction: 1, radius, step });
  return { wall, raised: normalizeConstructionRecord({ ...wall, revision: 2, top }) };
}

const stonesOf = (record) => planConstruction(record).modules.flatMap(({ placements }) => placements ?? []);

for (const style of ['irregular', 'flat', 'crenellated']) {
  test(`a steep ${style} top climbs in level blocks that all rest on something`, () => {
    const stones = stonesOf(raisedWall(style, { centre: 5, step: 2, radius: 3 }).raised);
    const bodies = stones.filter(({ category }) => category === 'field');
    assert.ok(Math.max(...bodies.map(({ support }) => support.top)) > 3.4, 'the wall rises');
    for (const { support, category } of stones) {
      if (support.bottom < 0.1 || category === 'coping') continue;
      const [from, to] = support.span;
      const held = bodies.some((other) => other.support.span[0] < to && other.support.span[1] > from
        && Math.abs(other.support.top - support.bottom) < 0.2 && other.support.bottom < support.bottom);
      const stacked = category !== 'field' && stones.some((other) => Math.abs(other.support.top - support.bottom) < 0.2);
      assert.ok(held || stacked, `${category} at ${from.toFixed(2)}, ${support.bottom.toFixed(2)}`);
    }
  });
}

test('raising an uneven wall moves no stone far away', () => {
  const { wall, raised } = raisedWall('irregular', { centre: 4, step: 1, radius: 2 });
  const farAway = (record) => stonesOf(record).map(({ support }) => support).filter(({ span }) => span[0] > 16);
  const before = farAway(wall);
  assert.ok(before.length > 20);
  assert.deepEqual(farAway(raised), before);
});

test('merlons stand over a door, and not over a gap that reaches the sky', () => {
  const { wall } = raisedWall('crenellated', { centre: 5, step: 1, radius: 3 });
  const [segmentId] = constructionPathSegmentIds(wall.path);
  const merlonsOver = (height = null) => {
    const opening = { id: 'gap', kind: 'door', segmentId, arcFraction: 0.5, width: 1.4, height, profile: 'flat' };
    const record = normalizeConstructionRecord({ ...wall, style: { key: 'ashlar', version: 1 }, features: height ? [opening] : [] });
    const [from, to] = [LENGTH / 2 - 0.6, LENGTH / 2 + 0.6];
    return stonesOf(record).filter(({ category, support }) => category === 'merlon' && support.span[1] > from && support.span[0] < to).length;
  };
  assert.ok(merlonsOver() > 0);
  assert.equal(merlonsOver(1.6), merlonsOver());
  assert.equal(merlonsOver(2.2), 0);
});
