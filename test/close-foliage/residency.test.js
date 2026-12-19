import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceFade, eligible, insertBest, projectedDiameter } from '../../src/editor/stylized/forest/closeSelection.js';

test('screen threshold, hysteresis, bounded ranks and reversing a partial handoff', () => {
  const t = { pixels: [160,128], metres: [4,5.5] };
  assert.ok(eligible(t, 145, 5, true));
  assert.ok(!eligible(t, 145, 5, false));
  assert.equal(advanceFade(advanceFade(0, true, 0.1, 0.2), false, 0.05, 0.2), 0.25);
  assert.equal(projectedDiameter(1, 4, { near: 0.1, projectionMatrix: { elements: { 5: 1 } } }), 270);
  const rows = [];
  for (const id of ['b','c','a']) insertBest(rows, { rank: 1, distance: 1, id }, 2);
  assert.deepEqual(rows.map(r => r.id), ['a','b']);
});
