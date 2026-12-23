import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene, Mesh, PlaneGeometry, MeshBasicMaterial } from 'three/webgpu';

import { DeferredWorkBudget } from '../src/editor/performance/DeferredWorkBudget.js';
import { StreamedDrawPreparation } from '../src/render/preparation/StreamedDrawPreparation.js';

test('queued draws publish under sustained earlier work without granting another frame budget', () => {
  let now = 0;
  const budget = new DeferredWorkBudget({ enabled: true, targetFps: 144, reserveMs: 0.5,
    minimumMs: 0.25, maximumMs: 1.2 });
  budget.slack.now = () => now;
  budget.slack.fixedMs = 9;
  const scene = new Scene(), geometry = new PlaneGeometry(), material = new MeshBasicMaterial();
  const meshes = Array.from({ length: 3 }, () => new Mesh(geometry, material));
  scene.add(...meshes);
  let renders = 0, earlierTurns = 0;
  const preparation = new StreamedDrawPreparation({ scene, renderer: {},
    settings: { enabled: true, meshesPerFrame: 1 }, render: () => { renders++; now += 0.25; } });
  preparation.discover();
  try {
    for (let frame = 0; frame < 12; frame++) {
      budget.beginFrame();
      // The real frame loop reserves before the terrain/scenery queues, but
      // compiles in the late render phase after mandatory simulation work.
      preparation.beginFrame(budget);
      budget.tryRun(() => { earlierTurns++; now += 0.25; });
      now += 9;
      preparation.flushBudgeted(null, budget);
      preparation.hidePending();
      assert.ok(budget.slack.deferredMs <= 0.250001, 'both consumers share the one floor');
      budget.endFrame();
    }
    assert.equal(renders, 3, 'every queued mesh gets a turn within four frames');
    assert.ok(earlierTurns >= 9, 'earlier queues retain their turns');
    assert.equal(preparation.pending.size, 0);
    assert.ok(meshes.every(mesh => mesh.visible && preparation.prepared.has(mesh)));
    budget.beginFrame();
    preparation.beginFrame(budget);
    assert.equal(budget.slack.deferredMs, 0, 'an empty queue reserves nothing');
    preparation.flushBudgeted(null, budget);
    assert.equal(renders, 3);
  } finally {
    preparation.dispose(); geometry.dispose(); material.dispose();
  }
});

test('aged alternate geometry reserves staged upload bytes and restores the original geometry', () => {
  const scene = new Scene(), base = new PlaneGeometry(), refined = new PlaneGeometry(1, 1, 2, 2);
  const material = new MeshBasicMaterial(), mesh = new Mesh(base, material);
  scene.add(mesh);
  const preparation = new StreamedDrawPreparation({ scene, renderer: {},
    settings: { enabled: true, meshesPerFrame: 1 } });
  let reserved = 0;
  const budget = {
    reserve: () => ({ cancel() {} }),
    reserveUpload: bytes => { reserved = bytes; return () => {}; },
  };
  try {
    preparation.markInitialScene();
    assert.equal(preparation.requestGeometry(mesh, material, refined), true);
    // Stand in for a supported backend, without allocating GPU buffers.
    Object.defineProperty(preparation.geometryUploads, 'supported', { value: true });
    preparation.geometryUploads.entries = target => {
      assert.equal(target.geometry, refined);
      return [{ attribute: refined.attributes.position }];
    };
    preparation.uploadEstimate.estimate = (target, _planned, excluded) => {
      assert.equal(target.geometry, refined);
      assert.ok(excluded.includes(refined.attributes.position));
      return { bytes: 64 };
    };
    for (let frame = 0; frame < 4; frame++) preparation.beginFrame(budget);
    assert.equal(reserved, preparation.uploadSliceBytes + 64);
    assert.equal(mesh.geometry, base);
  } finally {
    preparation.dispose(); base.dispose(); refined.dispose(); material.dispose();
  }
});

test('draws with staged buffers share a pass while loading and take their own in play', () => {
  const prepare = warmup => {
    const scene = new Scene(), geometry = new PlaneGeometry(), material = new MeshBasicMaterial();
    scene.add(...Array.from({ length: 6 }, () => new Mesh(geometry, material)));
    const passes = [];
    const preparation = new StreamedDrawPreparation({ scene, renderer: {},
      settings: { enabled: true, meshesPerFrame: 6, loadingMeshesPerFrame: 6 }, render: (_camera, draws) => passes.push(draws.length) });
    preparation.initialInstanceBudget = { sliceBytes: 1024 };
    preparation.geometryUploads.advance = () => ({ ready: true, bytes: 0, attributes: [geometry.attributes.position] });
    preparation.discover();
    preparation.preparationCostMs = 0.01;
    preparation.flush(null, () => false, 1024 * 1024, { warmup });
    preparation.dispose(); geometry.dispose(); material.dispose();
    return passes;
  };
  assert.deepEqual(prepare(true), [6]);
  assert.deepEqual(prepare(false), [1]);
});

test('a held load outlasts a quiet draw queue and ends when told', () => {
  const preparation = new StreamedDrawPreparation({ scene: new Scene(), renderer: {}, settings: { enabled: true } });
  for (let frame = 0; frame < 300; frame++) { preparation.holdLoading(); preparation.updateLoading(); }
  assert.equal(preparation.loading, true);
  preparation.endLoading();
  assert.equal(preparation.loading, false);
  preparation.beginLoading();
  for (let frame = 0; frame < 120; frame++) preparation.updateLoading();
  assert.equal(preparation.loading, false, 'outside a hold the idle frames still end it');
  preparation.dispose();
});

test('a load sends its next batch once the GPU has finished the last, and play is never held', async () => {
  const scene = new Scene(), geometry = new PlaneGeometry(), material = new MeshBasicMaterial();
  scene.add(...Array.from({ length: 6 }, () => new Mesh(geometry, material)));
  const finish = [];
  let passes = 0;
  const preparation = new StreamedDrawPreparation({ scene, renderer: {},
    settings: { enabled: true, meshesPerFrame: 1, loadingMeshesPerFrame: 2 }, render: () => { passes++; } });
  preparation.loadBatch.renderer = { backend: { isWebGPUBackend: true,
    device: { queue: { onSubmittedWorkDone: () => new Promise(resolve => { finish.push(resolve); }) } } } };
  const flush = warmup => preparation.flush(null, () => false, 1024 * 1024, { warmup });
  try {
    preparation.discover();
    flush(true); flush(true);
    assert.equal(passes, 1, 'the second batch waits');
    flush(false);
    assert.equal(passes, 2, 'play does not');
    finish[0]();
    await new Promise(resolve => { setImmediate(resolve); });
    flush(true);
    assert.equal(passes, 3);
  } finally { preparation.dispose(); geometry.dispose(); material.dispose(); }
});
