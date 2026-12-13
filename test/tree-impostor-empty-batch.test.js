import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { CpuTreeImpostorBatch } from '../src/editor/stylized/impostor/CpuTreeImpostorBatch.js';
import { GpuTreeImpostorBatch } from '../src/editor/stylized/impostor/GpuTreeImpostorBatch.js';
import { TreeImpostorBatch } from '../src/editor/stylized/impostor/TreeImpostorBatch.js';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';
import { InstancePublicationPlan } from '../src/editor/stylized/lod/InstancePublicationPlan.js';
import { completeIterator } from '../src/editor/stylized/ResumableIterator.js';
import { initialComputeDraw } from '../src/render/preparation/InitialInstancePreparation.js';

function createFixture(Batch, capacity = 4, initialUploadSlicing = false, options = {}) {
  const scene = new THREE.Scene();
  const atlas = {
    width: 4, height: 8, columns: 8, rows: 2, tileSize: 128,
    lowElevationDegrees: 12, highElevationDegrees: 58,
    albedo: new THREE.Texture(), normal: new THREE.Texture(),
  };
  const computes = [];
  const batch = new Batch({
    scene, atlas, capacity, name: 'test tree impostors', initialUploadSlicing,
    renderer: { backend: { isWebGPUBackend: true, device: { limits: {
      maxComputeInvocationsPerWorkgroup: 256, maxComputeWorkgroupSizeX: 256,
      maxComputeWorkgroupStorageSize: 16384, maxComputeWorkgroupsPerDimension: 65535,
    } } }, compute: (...args) => computes.push(args) },
    ...options,
  });
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera.updateMatrixWorld();
  return { batch, scene, camera, atlas, computes };
}

function isTraversed(scene, mesh) {
  const visible = [];
  scene.traverseVisible((object) => visible.push(object));
  return visible.includes(mesh);
}

const record = { x: 0, y: 0, z: -10, scale: 1, yaw: 0, fade: 1, seed: 0.3, radius: 1 };

test('reflection cameras recover off-screen impostors and restore the main selection after failure', () => {
  const { batch, camera, atlas } = createFixture(TreeImpostorBatch);
  batch.dispose();
  const owned = new TreeImpostorBatch({ renderer: {}, scene: new THREE.Scene(), atlas, capacity: 4, auxiliaryViews: true });
  try {
    owned.setRecords([{ ...record, z: 10 }]); owned.update(camera, { x: 0, z: 0 });
    assert.equal(owned.batch.mesh.visible, false);
    const reflection = camera.clone(); reflection.lookAt(0, 0, 10); reflection.updateMatrixWorld();
    assert.throws(() => owned.withCamera(reflection, { x: 0, z: 0 }, 0, () => {
      assert.equal(owned.auxiliary.geometry.instanceCount, 1); assert.equal(owned.auxiliary.mesh.visible, true);
      assert.equal(owned.batch.mesh.visible, false); throw new Error('capture');
    }), /capture/);
    assert.equal(owned.auxiliary.mesh.visible, false); assert.equal(owned.batch.mesh.visible, false);
    assert.equal(owned.batch.geometry.instanceCount, 0);
  } finally { owned.dispose(); atlas.albedo.dispose(); atlas.normal.dispose(); }
});

test('auxiliary diagnostics count only reflection selection and distinguish reused visibility', () => {
  const { batch, camera, atlas } = createFixture(TreeImpostorBatch); batch.dispose();
  const owned = new TreeImpostorBatch({ renderer: {}, scene: new THREE.Scene(), atlas, capacity: 4, auxiliaryViews: true });
  try {
    owned.setRecords([record, { ...record, x: 1000 }]);
    PerfCounters.reset(); owned.update(camera, { x: 0, z: 0 });
    assert.equal(PerfCounters.get('treeImpostorAuxiliaryUpdates'), 0);
    owned.withCamera(camera, { x: 0, z: 0 }, 0, () => {});
    owned.withCamera(camera, { x: 0, z: 0 }, 1, () => {});
    assert.equal(PerfCounters.get('treeImpostorAuxiliaryUpdates'), 2);
    assert.equal(PerfCounters.get('treeImpostorAuxiliaryRecordsTested'), 2);
    assert.equal(PerfCounters.get('treeImpostorAuxiliaryCacheHits'), 1);
    camera.position.x = 1; camera.updateMatrixWorld();
    assert.throws(() => owned.withCamera(camera, { x: 0, z: 0 }, 2, () => { throw new Error('render'); }), /render/);
    assert.equal(PerfCounters.get('treeImpostorAuxiliaryRecordsTested'), 4);
    assert.equal(PerfCounters.get('treeImpostorAuxiliaryUpdates'), 3);
    assert.equal(owned.auxiliary.mesh.visible, false);
    assert.ok(PerfCounters.get('treeImpostorAuxiliaryCpuMs') >= 0);
  } finally { owned.dispose(); atlas.albedo.dispose(); atlas.normal.dispose(); }
});

for (const Batch of [GpuTreeImpostorBatch, CpuTreeImpostorBatch]) {
  test(`${Batch.name} uploads only a changed fade and retains pending writes`, () => {
    const { batch, camera, atlas, computes } = createFixture(Batch, 1000);
    const origin = { x: 0, z: 0 };
    const records = Array.from({ length: 1000 }, (_, index) => ({ ...record, seed: index / 1000 }));
    const attributes = batch.transformBuffer
      ? [batch.transformBuffer, batch.parameterBuffer, batch.appearanceBuffer]
      : ['instanceTransform', 'instanceImpostorParams', 'instanceImpostorAppearance']
        .map(name => batch.geometry.getAttribute(name));
    try {
      batch.setRecords(records);
      batch.update(camera, origin);
      attributes.forEach(attribute => attribute.clearUpdateRanges());
      const unchanged = attributes.map(attribute => attribute.array.slice());
      const submissions = computes.length;
      records[500].fade = 0.5;
      batch.setRecords(records);
      batch.update(camera, origin, 16);
      assert.deepEqual(attributes[0].array, unchanged[0]);
      assert.deepEqual(attributes[2].array, unchanged[2]);
      assert.deepEqual(attributes.map(attribute => attribute.updateRanges),
        [[], [{ start: 2000, count: 4 }], []]);
      assert.equal(computes.length, submissions, 'a fade must not rerun GPU visibility');
      const versions = attributes.map(attribute => attribute.version);
      batch.setRecords(records);
      batch.update(camera, origin, 32);
      assert.deepEqual(attributes.map(attribute => attribute.version), versions,
        'the same float values must not dirty buffers again');
      assert.deepEqual(attributes[1].updateRanges, [{ start: 2000, count: 4 }],
        'a write not yet drawn must survive an unchanged update');
      records[900].fade = 0.25;
      batch.setRecords(records);
      batch.update(camera, origin, 48);
      assert.deepEqual(attributes[1].updateRanges,
        [{ start: 2000, count: 4 }, { start: 3600, count: 4 }]);
      assert.equal(attributes[1].array[3601], 0.25);
    } finally { batch.dispose(); atlas.albedo.dispose(); atlas.normal.dispose(); }
  });
}

test('GPU visibility refreshes for changed positions and radii but not appearance', () => {
  const { batch, camera, atlas, computes } = createFixture(GpuTreeImpostorBatch);
  try {
    batch.setRecords([record]); batch.update(camera, { x: 0, z: 0 });
    const submissions = computes.length;
    batch.setRecords([{ ...record, appearance: [0.2, 0.3, 0.4, 0.5] }]);
    batch.update(camera, { x: 0, z: 0 });
    assert.equal(computes.length, submissions);
    batch.setRecords([{ ...record, x: 1000 }]);
    batch.update(camera, { x: 0, z: 0 });
    assert.equal(computes.length, submissions + 1);
    batch.setRecords([{ ...record, x: 1000, radius: 2000 }]);
    batch.update(camera, { x: 0, z: 0 });
    assert.equal(computes.length, submissions + 2);
  } finally { batch.dispose(); atlas.albedo.dispose(); atlas.normal.dispose(); }
});

test('CPU visibility reuses stationary frames and refreshes for camera, projection, origin and records', () => {
  const { batch, camera, atlas } = createFixture(CpuTreeImpostorBatch);
  let checks = 0;
  const update = (view, origin, timestamp) => {
    const visible = batch.update(view, origin, timestamp);
    checks += batch.lastCullRecordCount;
    return visible;
  };
  try {
    batch.setRecords([record]);
    assert.equal(update(camera, { x: 0, z: 0 }), 1);
    for (let frame = 1; frame <= 100; frame++) update(camera, { x: 0, z: 0 }, frame);
    assert.equal(checks, 1);
    assert.equal(batch.uniforms.time.value, 0.1, 'animation time must still advance');
    camera.position.x = 0.1;
    update(camera, { x: 0, z: 0 });
    assert.equal(checks, 2);
    camera.fov = 70; camera.updateProjectionMatrix();
    update(camera, { x: 0, z: 0 });
    assert.equal(checks, 3);
    update(camera, { x: 1, z: 0 });
    assert.equal(checks, 4);
    assert.equal(batch.geometry.getAttribute('instanceTransform').array[0], -1);
    batch.setRecords([{ ...record, x: 1000 }]);
    assert.equal(update(camera, { x: 1, z: 0 }), 0);
    assert.equal(checks, 5);
    batch.setRecords([record]);
    const reflection = camera.clone(); reflection.lookAt(0, 0, 10);
    assert.equal(update(reflection, { x: 0, z: 0 }), 0);
    assert.equal(update(camera, { x: 0, z: 0 }), 1,
      'returning from a reflection camera must restore the main view');
    camera.coordinateSystem = THREE.WebGPUCoordinateSystem;
    update(camera, { x: 0, z: 0 });
    assert.equal(checks, 8);
  } finally { batch.dispose(); atlas.albedo.dispose(); atlas.normal.dispose(); }
});

test('impostor batches can share one compute submission', () => {
  const { batch, camera, atlas, computes } = createFixture(GpuTreeImpostorBatch);
  try {
    const queue = [];
    batch.setRecords([record]);
    batch.update(camera, { x: 0, z: 0 }, 0, queue);
    assert.deepEqual(queue, [batch.computeReset, batch.computeCull]);
    assert.equal(computes.length, 0);
    batch.setRecords([]);
    const reset = [];
    batch.update(camera, { x: 0, z: 0 }, 0, reset);
    assert.deepEqual(reset, [batch.computeReset]);
  } finally {
    batch.dispose();
    atlas.albedo.dispose();
    atlas.normal.dispose();
  }
});

test('empty GPU impostor batches leave render traversal and can become populated again', () => {
  const { batch, scene, camera, atlas, computes } = createFixture(GpuTreeImpostorBatch);
  try {
    assert.equal(isTraversed(scene, batch.mesh), false, 'new empty GPU batch must start hidden');
    batch.setRecords([record]);
    batch.update(camera, { x: 0, z: 0 });
    assert.ok(isTraversed(scene, batch.mesh));
    assert.equal(computes.length, 1, 'reset and cull share one encoder');
    assert.deepEqual(computes[0][0], [batch.computeReset, batch.computeCull]);
    assert.equal(batch.computeCull.dispatchSize, 1);

    batch.setRecords([]);
    batch.update(camera, { x: 0, z: 0 });
    assert.equal(isTraversed(scene, batch.mesh), false);
    assert.equal(computes.length, 2, 'the previous indirect instance count still resets');
    batch.update(camera, { x: 0, z: 0 });
    assert.equal(computes.length, 2, 'an empty batch does not keep dispatching');

    batch.setRecords([record]);
    batch.update(camera, { x: 0, z: 0 });
    assert.ok(isTraversed(scene, batch.mesh));
    assert.equal(computes.length, 3);

    batch.update(camera, { x: 0, z: 0 });
    assert.equal(computes.length, 3, 'an unchanged view keeps the last cull');
    batch.update(camera, { x: 64, z: 0 });
    assert.equal(computes.length, 4, 'an origin move culls again');
    camera.position.x += 1; camera.updateMatrixWorld();
    batch.update(camera, { x: 64, z: 0 });
    assert.equal(computes.length, 5, 'a camera move culls again');
    batch.setRecords([record, record]);
    batch.update(camera, { x: 64, z: 0 });
    assert.equal(computes.length, 6, 'new records cull again');
    assert.equal(batch.computeCull.dispatchSize, 2);
  } finally {
    batch.dispose();
    atlas.albedo.dispose();
    atlas.normal.dispose();
  }
});

test('CPU impostor batches leave render traversal when empty or entirely culled', () => {
  const { batch, scene, camera, atlas } = createFixture(CpuTreeImpostorBatch);
  try {
    assert.equal(isTraversed(scene, batch.mesh), false, 'new empty CPU batch must start hidden');
    batch.setRecords([record]);
    assert.equal(batch.update(camera, { x: 0, z: 0 }), 1);
    assert.ok(isTraversed(scene, batch.mesh));

    batch.setRecords([]);
    assert.equal(batch.update(camera, { x: 0, z: 0 }), 0);
    assert.equal(isTraversed(scene, batch.mesh), false);

    batch.setRecords([{ ...record, x: 1000 }]);
    assert.equal(batch.update(camera, { x: 0, z: 0 }), 0);
    assert.equal(isTraversed(scene, batch.mesh), false);

    batch.setRecords([record]);
    assert.equal(batch.update(camera, { x: 0, z: 0 }), 1);
    assert.ok(isTraversed(scene, batch.mesh));
  } finally {
    batch.dispose();
    atlas.albedo.dispose();
    atlas.normal.dispose();
  }
});

test('opt-in GPU impostor prewarm never dispatches live records or exposes the replacement', () => {
  const { batch, atlas, computes } = createFixture(GpuTreeImpostorBatch, 4, true);
  try {
    const draw = initialComputeDraw(batch.mesh);
    assert.ok(draw.isDormant());
    assert.equal(batch.mesh.visible, false);
    assert.equal(draw.storageAttributes.length, 5);
    const stage = new InstancePublicationPlan();
    completeIterator(batch.iterateRecordPublication([record], stage));
    assert.ok(stage.replacementDraws.has(batch.mesh));
    assert.equal(batch.recordCount, 0);
    assert.equal(batch.countUniform.value, 0);
    draw.prepare(); draw.prepare();
    assert.equal(computes.length, 1);
    assert.equal(batch.computeCull.dispatchSize, 1);
    assert.equal(batch.mesh.visible, false);
    stage.commit();
    assert.equal(batch.recordCount, 1);
    assert.equal(batch.mesh.visible, true);
    draw.prepare();
    assert.equal(computes.length, 1);
  } finally {
    batch.dispose();
    assert.equal(initialComputeDraw(batch.mesh), undefined);
    atlas.albedo.dispose(); atlas.normal.dispose();
  }
});

test('workgroup candidate keeps reset/cull batching and rounds dispatch size for partial groups', () => {
  const { batch, camera, atlas, computes } = createFixture(GpuTreeImpostorBatch, 129, true, { workgroupCompaction: true });
  try {
    assert.equal(batch.compactionPlan.width, 64);
    assert.equal(batch.computeCull.count, null, 'no implicit early-return guard before barriers');
    initialComputeDraw(batch.mesh).prepare();
    assert.deepEqual(batch.computeCull.dispatchSize, [1, 1, 1]);
    batch.setRecords(Array.from({ length: 65 }, () => record));
    const queue = [];
    batch.update(camera, { x: 0, z: 0 }, 0, queue);
    assert.deepEqual(queue, batch.cullPass);
    assert.deepEqual(batch.computeCull.dispatchSize, [2, 1, 1]);
    assert.equal(computes.length, 1);
    batch.setRecords([]);
    const reset = [];
    batch.update(camera, { x: 0, z: 0 }, 16, reset);
    assert.deepEqual(reset, [batch.computeReset]);
    batch.setRecords([record]);
    batch.update(camera, { x: 0, z: 0 }, 32);
    assert.deepEqual(batch.computeCull.dispatchSize, [1, 1, 1]);
  } finally { batch.dispose(); atlas.albedo.dispose(); atlas.normal.dispose(); }
});
