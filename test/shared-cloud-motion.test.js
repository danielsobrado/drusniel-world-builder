import test from 'node:test';
import assert from 'node:assert/strict';
import { cloudMotionPhase, sharedCloudMotionRequested } from '../src/editor/stylized/AtmosphereMotion.js';

test('cloud motion phases reproduce the original float32 arithmetic', () => {
  const f = Math.fround;
  for (const time of [0, 0.001, 12.35, 86400, 1e6, -12]) {
    for (const speed of [0, 0.035, -0.02, 0.2]) {
      const drift = f(f(time) * f(speed));
      const phase = f(drift * f(2.4));
      assert.deepEqual(cloudMotionPhase(time, speed), {
        drift, driftY: f(drift * f(0.37)), phase, phaseY: f(phase * f(0.71)),
      });
    }
  }
});

test('shared motion is independently opt-in', () => {
  assert.equal(sharedCloudMotionRequested('?sharedCloudMotion=1'), true);
  for (const search of ['', '?sharedCloudMotion=true', '?sharedCloudMotion=0']) {
    assert.equal(sharedCloudMotionRequested(search), false);
  }
});
