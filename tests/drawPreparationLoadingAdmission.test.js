import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene } from 'three/webgpu';
import { StreamedDrawPreparation } from '../src/render/preparation/StreamedDrawPreparation.js';
import { DrawPreparationPriority } from '../src/render/preparation/DrawPreparationPriority.js';

const budget = warmup => ({ warmup, reserve: () => null, reserveUpload: () => () => {} });

test('a load admits loading-sized batches and ends once the queue stays empty', () => {
  const preparation = new StreamedDrawPreparation({ scene: new Scene(), renderer: {},
    settings: { enabled: true, meshesPerFrame: 2, loadingMeshesPerFrame: 16, loadingMaxSeconds: 60 } });
  try {
    assert.equal(preparation.loading, true);
    assert.equal(preparation.admission(budget(true)), 16);
    assert.equal(preparation.admission(budget(false)), 2);
    preparation.beginFrame(budget(true));
    assert.equal(preparation.compileLimit, 16);
    for (let frame = 0; frame < 120; frame++) preparation.beginFrame(budget(true));
    assert.equal(preparation.loading, false);
    preparation.beginFrame(budget(false));
    assert.equal(preparation.compileLimit, 8);
    preparation.beginLoading();
    assert.equal(preparation.loading, true);
  } finally { preparation.dispose(); }
});

test('a load is timed in frames, so slow ones do not cut it short', (t) => {
  let clock = 0;
  t.mock.method(performance, 'now', () => clock);
  const preparation = new StreamedDrawPreparation({ scene: new Scene(), renderer: {},
    settings: { enabled: true, loadingMaxSeconds: 60 } });
  Object.defineProperty(preparation, 'requiredPending', { value: 1 });
  const run = (frames, ms) => { for (let frame = 0; frame < frames; frame++) { clock += ms; preparation.updateLoading(); } };
  try {
    run(100, 1000);
    assert.equal(preparation.loading, true, 'a hundred seconds at a frame a second is still one load');
    preparation.beginLoading();
    run(3500, 17);
    assert.equal(preparation.loading, true);
    run(100, 17);
    assert.equal(preparation.loading, false, 'at 60 fps the cap is the clock');
  } finally { preparation.dispose(); }
});

test('nearby draws ahead of the camera are prepared before ones behind it', () => {
  const priority = new DrawPreparationPriority();
  priority.update({ x: 0, z: 0 }, { x: 0, z: 0 }, 0, { x: 0, z: -1 });
  const at = (x, z) => ({ matrixWorld: { elements: Object.assign(new Array(16).fill(0), { 12: x, 14: z }) } });
  const behind = at(0, 10), ahead = at(0, -30), far = at(0, -200);
  priority.turn = 0;
  assert.deepEqual([...priority.ordered(new Set([far, behind, ahead]), () => false)], [ahead, behind, far]);
});
