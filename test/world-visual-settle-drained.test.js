import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldVisualQa } from '../src/editor/performance/qa/WorldVisualQa.js';

test('settle counts ready frames only after the draw queue has drained since the cut', async () => {
  const previous = globalThis.requestAnimationFrame;
  let frames = 0;
  const drawPreparation = { loading: true };
  globalThis.requestAnimationFrame = resolve => setImmediate(() => { if (++frames === 30) drawPreparation.loading = false; resolve(); });
  try {
    const qa = Object.create(WorldVisualQa.prototype);
    Object.assign(qa, { editor: { drawPreparation }, disposed: false, readiness: () => ({ ready: true,
      terrain: { loading: 0, pendingCommits: 0 }, scenery: { ready: true }, collision: true, construction: true, reflections: { ready: true } }) });
    const result = await qa.settle({ timeoutMs: 5000 });
    assert.equal(frames, 89); // 29 frames held by the loading queue, then 60 ready frames
    assert.equal(result.timing.loadingBoost, false);
  } finally { globalThis.requestAnimationFrame = previous; }
});
