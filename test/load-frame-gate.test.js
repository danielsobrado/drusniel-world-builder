import assert from 'node:assert/strict';
import test from 'node:test';
import { createLoadFrameGate, LoadFrameGate } from '../src/editor/performance/qa/LoadFrameGate.js';

const drawn = (gate, frames, unattended) => Array.from({ length: frames }, () => gate.draws(unattended));

test('an unattended load draws one frame in four, and play draws every frame', () => {
  const gate = new LoadFrameGate();
  assert.deepEqual(drawn(gate, 8, true), [false, false, false, true, false, false, false, true]);
  assert.ok(drawn(gate, 10, false).every(Boolean));
  gate.draws(true);
  assert.equal(gate.draws(false), true, 'the first frame after the load is drawn');
  assert.deepEqual(drawn(gate, 4, true), [false, false, false, true]);
});

test('the control arm draws every frame of a load', () => {
  assert.ok(drawn(createLoadFrameGate('?qa=chunk-cross&qaLoadRender=1'), 8, true).every(Boolean));
  assert.equal(createLoadFrameGate('?qa=chunk-cross').draws(true), false);
});
