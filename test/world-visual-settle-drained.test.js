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

test('each look shot starts from a fresh page\'s ground weather, keeping a cover QA holds', async () => {
  const { SnowCover } = await import('../src/editor/weather/storm/SnowCover.js');
  const { SandCover } = await import('../src/editor/weather/storm/SandCover.js');
  const { SurfaceWetness } = await import('../src/editor/weather/surfaceWetness.js');
  const snowCover = new SnowCover(), sandCover = new SandCover({ buildSeconds: 10, fadeSeconds: 10 });
  const surfaceWetness = new SurfaceWetness(undefined, { value: 0 }, { value: new (await import('three/webgpu')).Vector3() });
  snowCover.snap(0.9); sandCover.snap(0.4);
  for (let i = 0; i < 400; i++) surfaceWetness.update(0.5, 1);
  const settled = [];
  const qa = Object.create(WorldVisualQa.prototype);
  qa.editor = { surfaceWetness, snowCover, sandCover,
    wetnessField: { settle: () => settled.push('wetness') }, snowField: { settle: () => settled.push('snow') } };
  assert.deepEqual(qa.resetWeatherState(), { wetness: 0, snowCover: 0, sandCover: 0 });
  assert.deepEqual(settled, ['wetness', 'snow'], 'the GPU fields redraw');
  snowCover.frozen = { value: 0.7, melting: 0.2 };
  assert.equal(qa.resetWeatherState().snowCover, 0.7, 'a held cover stays held');
  qa.editor = {};
  assert.deepEqual(qa.resetWeatherState(), { wetness: null, snowCover: null, sandCover: null }, 'a page without weather');
});
