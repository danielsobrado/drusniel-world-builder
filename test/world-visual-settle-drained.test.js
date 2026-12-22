import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldVisualQa } from '../src/editor/performance/qa/WorldVisualQa.js';

test('settle holds the load until everything is ready, then wants 60 ready frames and a second', async () => {
  const previous = globalThis.requestAnimationFrame;
  let frames = 0;
  const drawPreparation = { loading: true, held: 0, holdLoading() { this.loading = true; this.held++; }, endLoading() { this.loading = false; } };
  globalThis.requestAnimationFrame = resolve => setTimeout(() => { frames++; resolve(); }, 1);
  try {
    const qa = Object.create(WorldVisualQa.prototype);
    Object.assign(qa, { editor: { drawPreparation }, disposed: false, readiness: () => ({ ready: frames >= 30,
      terrain: { loading: 0, pendingCommits: 0 }, scenery: { ready: frames >= 30 }, collision: true, construction: true, reflections: { ready: true } }) });
    const result = await qa.settle({ timeoutMs: 5000 });
    assert.equal(drawPreparation.held, 29);
    assert.ok(result.readyFrames >= 60);
    assert.ok(result.waitedMs - result.firstReadyMs.scenery >= 999, 'fast frames alone do not settle');
    assert.equal(result.timing.loadingBoost, false);
  } finally { globalThis.requestAnimationFrame = previous; }
});

test('a settle reports itself as unattended until only reflections, which need drawn frames, are missing', async () => {
  const previous = globalThis.requestAnimationFrame;
  const seen = new Map();
  let frames = 0;
  const qa = Object.create(WorldVisualQa.prototype);
  globalThis.requestAnimationFrame = resolve => setTimeout(() => { seen.set(frames++, qa.settling); resolve(); }, 1);
  try {
    Object.assign(qa, { editor: {}, disposed: false, readiness: () => ({ ready: frames >= 20,
      terrain: { loading: 0, pendingCommits: 0 }, scenery: { ready: frames >= 10 }, collision: true, construction: true, reflections: { ready: frames >= 20 } }) });
    await qa.settle({ timeoutMs: 5000 });
    assert.equal(seen.get(5), true);
    assert.equal(seen.get(15), false, 'reflections alone: every frame is drawn');
    assert.equal(qa.settling, false);
    qa.readiness = () => ({ ready: false, terrain: { loading: 1, pendingCommits: 0 }, scenery: { ready: false }, collision: true, construction: true, reflections: { ready: true } });
    await assert.rejects(qa.settle({ timeoutMs: 30 }), /did not settle/);
    assert.equal(qa.settling, false, 'a failed settle does not leave the page half drawn');
  } finally { globalThis.requestAnimationFrame = previous; }
});

test('each look shot asks for its own weather at steady state before its warmup', async () => {
  const realFrame = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = resolve => setTimeout(resolve, 0);
  try {
    const requests = [], settled = [];
    const qa = Object.create(WorldVisualQa.prototype);
    qa.editor = {
      requestWeatherSnap: frames => requests.push(frames),
      surfaceWetness: { value: 1 }, snowCover: { value: 0.8 }, sandCover: { value: 0 },
      wetnessField: { settle: () => settled.push('wetness') }, snowField: { settle: () => settled.push('snow') },
    };
    assert.deepEqual(await qa.resetWeatherState(), { wetness: 1, snowCover: 0.8, sandCover: 0 });
    assert.deepEqual(requests, [2], 'the frame loop snaps for two frames');
    assert.deepEqual(settled, ['wetness', 'snow'], 'the GPU fields redraw');
    qa.editor = {};
    assert.equal(await qa.resetWeatherState(), null, 'a page without the snap keeps its weather');
  } finally {
    globalThis.requestAnimationFrame = realFrame;
  }
});

test('a capture replays its last seconds on a fixed step after forgetting the motion so far', async () => {
  const realFrame = globalThis.requestAnimationFrame;
  const { vegetationVisualTimeOverride, setVegetationVisualTime } = await import('../src/editor/stylized/VegetationVisualClock.js');
  const { waterVisualClock, setWaterTimeOverride } = await import('../src/editor/water/WaterVisualClock.js');
  const seen = [];
  globalThis.requestAnimationFrame = resolve => { seen.push(vegetationVisualTimeOverride()); setTimeout(resolve, 0); };
  try {
    const restarted = [];
    const qa = Object.create(WorldVisualQa.prototype);
    qa.editor = {
      worldAmbience: { system: { restartVisualHistory: start => restarted.push(['ambient', start]) } },
      stylizedSurface: { oceanFft: { restartVisualHistory: () => restarted.push(['foam']) } },
      terrainView: { coastalSwash: { restartVisualHistory: () => restarted.push(['swash']) } },
    };
    assert.equal(await qa.replayVisualTime(600, { replaySeconds: 0.1, step: 0.05 }), 600);
    assert.deepEqual(restarted, [['ambient', 599.9], ['foam'], ['swash']]);
    assert.deepEqual(seen.map(t => Math.round(t * 100) / 100), [599.9, 599.95, 600]);
    assert.equal(vegetationVisualTimeOverride(), 600, 'then holds');
    assert.equal(waterVisualClock.value, 600);
    await assert.rejects(qa.replayVisualTime(Number.NaN), /Invalid visual replay/);
  } finally {
    globalThis.requestAnimationFrame = realFrame;
    setVegetationVisualTime(null);
    setWaterTimeOverride(null);
  }
});

test('a fly pose settles without collision, which only a player pose waits on', () => {
  const qa = Object.create(WorldVisualQa.prototype);
  const editor = qa.editor = {
    viewModeController: { mode: 'fly', camera: {} },
    // A world load re-attached collision; with the player disabled in flight it never updates.
    playerController: { getStatus: () => ({ collision: { ready: false } }) },
    terrainView: { getStreamingStatus: () => ({ loading: 0, pendingCommits: 0 }), interiorResidency: null },
    stylizedSurface: { getPreparationStatus: () => ({ ready: true }) },
  };
  const flying = qa.readiness();
  assert.equal(flying.ready, true);
  assert.equal(flying.collisionRequired, false);
  editor.viewModeController.mode = 'walk';
  const walking = qa.readiness();
  assert.equal(walking.ready, false, 'a player pose still waits on collision');
  assert.equal(walking.collision, false);
});
