import assert from 'node:assert/strict';
import test from 'node:test';
import { stepLightingSettle } from '../src/editor/performance/qa/WorldVisualLighting.js';

test('a slow ease does not pass as settled lighting', () => {
  // 0.0005 per frame: under the per-frame epsilon, 0.03 over a 60-frame window.
  const state = { anchor: null, frames: 0 };
  let longest = 0;
  for (let i = 0; i < 300; i += 1) longest = Math.max(longest, stepLightingSettle(state, [1 - i * 0.0005]));
  assert.ok(longest < 60, `a drifting light counted ${longest} steady frames`);

  const still = { anchor: null, frames: 0 };
  let frames = 0;
  for (let i = 0; i < 61; i += 1) frames = stepLightingSettle(still, [0.25 + (i % 2) * 1e-5]);
  assert.equal(frames, 60, 'jitter below epsilon is steady');
});
