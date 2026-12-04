import assert from 'node:assert/strict';
import test from 'node:test';
import { crownShape, shapePoint } from '../scripts/shape-meadow-crowns.mjs';

test('the trunk base stays put and the crown leans and fills out on one side', () => {
  const shape = crownShape(7);
  assert.deepEqual(shapePoint([1, 0, 2], 100, shape), [1, 0, 2]);
  const top = shapePoint([0, 100, 0], 100, shape);
  const lean = Math.hypot(top[0], top[2]);
  assert.ok(Math.abs(lean - shape.lean * 100) < 1e-9, 'the top leans by lean x height');
  const full = shapePoint([10 * Math.cos(shape.fullAngle), 100, 10 * Math.sin(shape.fullAngle)], 100, shape);
  const thin = shapePoint([-10 * Math.cos(shape.fullAngle), 100, -10 * Math.sin(shape.fullAngle)], 100, shape);
  const centre = [Math.cos(shape.leanAngle) * lean, Math.sin(shape.leanAngle) * lean];
  assert.ok(Math.hypot(full[0] - centre[0], full[2] - centre[1]) > Math.hypot(thin[0] - centre[0], thin[2] - centre[1]), 'one side is fuller');
});

test('every meadow tree gets its own shape', () => {
  const shapes = Array.from({ length: 9 }, (_, i) => crownShape(i + 1));
  assert.equal(new Set(shapes.map(s => s.leanAngle.toFixed(3))).size, 9);
  for (const s of shapes) assert.ok(s.lean >= 0.05 && s.lean <= 0.12 && s.fullness >= 0.22 && s.fullness <= 0.4);
});
