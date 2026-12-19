import assert from 'node:assert/strict';
import test from 'node:test';
import { ambientVisualTime, stepAmbientClock, AMBIENT_MAX_STEP_SECONDS } from '../src/editor/stylized/ambient/ambientClock.js';
import { setVegetationVisualTime } from '../src/editor/stylized/VegetationVisualClock.js';

test('the ambient clock runs on frame time in play and on the held visual clock in QA', () => {
  const clock = { elapsed: 0, lastVisual: null };
  try {
    assert.equal(stepAmbientClock(clock, 0.05), 0.05);
    assert.equal(stepAmbientClock(clock, 5), AMBIENT_MAX_STEP_SECONDS, 'a stall steps at most the cap');
    assert.ok(Math.abs(ambientVisualTime.value - 0.15) < 1e-9);
    setVegetationVisualTime(600);
    assert.equal(stepAmbientClock(clock, 0.05), 0, 'the first held frame does not step');
    assert.equal(ambientVisualTime.value, 600, 'and shows the held time');
    assert.equal(stepAmbientClock(clock, 0.5), 0, 'a frozen clock never steps, whatever the frame took');
    setVegetationVisualTime(600 + 1 / 60);
    assert.ok(Math.abs(stepAmbientClock(clock, 0.5) - 1 / 60) < 1e-9, 'a replaying clock steps by its own advance');
    setVegetationVisualTime(null);
    assert.equal(stepAmbientClock(clock, 0.02), 0.02, 'play resumes on frame time');
  } finally {
    setVegetationVisualTime(null);
  }
});
