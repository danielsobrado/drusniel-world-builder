import test from 'node:test';
import assert from 'node:assert/strict';
import { createSceneryConsumers } from '../src/editor/stylized/SceneryWorkScheduler.js';
import { syncViewRebuildQueue } from '../src/editor/stylized/ViewRebuildQueue.js';
import { StylizedBuildQueue } from '../src/editor/stylized/StylizedBuildQueue.js';
import { stepViewRebuild } from '../src/editor/stylized/StagedViewRebuild.js';
import { ITERATOR_PENDING } from '../src/editor/stylized/ResumableIterator.js';
import { FrameProfiler } from '../src/editor/performance/qa/FrameProfiler.js';
import { trackedWorldResources } from '../src/editor/performance/qa/WorldVisualResources.js';

test('cancelled scenery requests cannot strand queue readiness', () => {
  const queue = new StylizedBuildQueue({ now: () => 0 });
  queue.enqueue({ key: 'obsolete' });
  const surface = { treeBuildQueue: queue, treeView: { pendingLodRebuild: null },
    syncSceneryQueue: syncViewRebuildQueue };
  assert.equal(createSceneryConsumers(surface).tree.pending(), false);
  assert.equal(queue.size, 0);
  assert.equal(queue.getDiagnostics().cancelled, 1);
});

test('same-chunk camera cut cancels unfinished scenery publication', () => {
  const focus = { chunkX: 2, chunkZ: 3 };
  const terrainView = { focusChunk: focus, preparationGeneration: 1 };
  const view = { terrainView, pendingRebuild: { key: 'a', updateKey: 'a', focus } };
  const published = [];
  let cancelled = 0, ready = false;
  const factory = function* () {
    const generation = terrainView.preparationGeneration;
    try {
      while (!ready) yield ITERATOR_PENDING;
      published.push(generation);
      return true;
    } finally {
      if (!ready) cancelled++;
    }
  };
  stepViewRebuild(view, view.pendingRebuild, () => false, factory);
  terrainView.preparationGeneration++;
  stepViewRebuild(view, view.pendingRebuild, () => false, factory);
  assert.equal(cancelled, 1);
  ready = true;
  stepViewRebuild(view, view.pendingRebuild, () => false, factory);
  assert.deepEqual(published, [2]);
});

test('frame summary computes lows from the slowest retained frame durations', () => {
  const profiler = new FrameProfiler();
  profiler.start();
  let timestamp = 0;
  profiler.beginFrame(timestamp);
  profiler.endFrame();
  for (let i = 0; i < 200; i++) {
    timestamp += i === 198 ? 40 : i === 199 ? 60 : 10;
    profiler.beginFrame(timestamp);
    profiler.endFrame();
  }
  const summary = profiler.summarize();
  assert.equal(summary.fps1Low, 20);
  assert.equal(summary.fps01Low, 1000 / 60);
  profiler.start();
  assert.equal(profiler.summarize().fps1Low, null);
});

test('resource accounting identifies water fields even when referenced by scene materials', () => {
  const texture = { isTexture: true, image: { data: new Uint8Array(16) } };
  const flow = { isTexture: true, image: { data: new Uint8Array(8) } };
  const matrix = new Float32Array(16);
  const object = { material: { map: texture }, instanceMatrix: { array: matrix } };
  const editor = {
    terrainView: { scene: { traverse: visit => visit(object) }, worldStore: { generator: {} } },
    stylizedSurface: { waterSlots: [{ waterFieldTexture: texture, waterFlowTexture: flow },
      { waterFieldTexture: texture }] },
  };
  const report = trackedWorldResources(editor);
  assert.equal(report.accountingVersion, 3);
  assert.equal(report.waterTextureBytes, 24);
  assert.deepEqual(report.waterFields, { field: 16, flow: 8, appearance: 0, obstacle: 0 });
  assert.equal(report.instanceBytes, 64);
  assert.equal(report.textureBytes, 0);
  assert.equal(report.total, 88);
});

test('voxel accounting includes compute-only storage without double-counting scene attributes', () => {
  const positions = { array: new Float32Array(16) };
  const density = { array: new Float32Array(8) };
  const editor = {
    terrainView: { scene: { traverse: visit => visit({ geometry: { attributes: { position: positions } } }) },
      worldStore: { generator: {} } },
    stylizedSurface: {},
    voxelPrototype: { slots: [{ chunk: { positionBuffer: positions, densityBuffer: density } }] },
  };
  const report = trackedWorldResources(editor);
  assert.deepEqual(report.voxel, { slots: 1, storageBytes: 96, additionalBytes: 32 });
  assert.equal(report.total, 96 + report.sceneryPatchPoolBytes);
});
