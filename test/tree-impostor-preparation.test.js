import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { StylizedTreeView } from '../src/editor/stylized/StylizedTreeView.js';
import { rebuildTreeLod } from '../src/editor/stylized/TreeLodAssembler.js';

function fakeBatch(name) {
  return { batch: { mesh: { name, userData: {} } }, auxiliary: { mesh: { name: `${name}-aux`, userData: {} } } };
}

test('impostor batches go through draw preparation, also when they arrive before it exists', () => {
  const view = Object.create(StylizedTreeView.prototype);
  view.terrainView = { drawPreparation: null };
  const early = fakeBatch('early');
  view.impostorBatches = [early, null];

  view.prepareImpostorBatch(early);
  for (const mesh of [early.batch.mesh, early.auxiliary.mesh]) {
    assert.equal(mesh.userData.deferInitialPreparation, true);
    assert.equal(mesh.userData.skipWarmup, true);
  }

  const registered = [];
  const pending = new Set();
  // discover() ignores skipWarmup meshes, so the flags must be cleared before registering.
  view.terrainView.drawPreparation = {
    pending,
    register: (mesh) => {
      assert.equal(mesh.userData.skipWarmup, false);
      registered.push(mesh.name);
      pending.add(mesh);
    },
  };
  view.impostorVersion = 1;
  view.lastUpdateKey = 'stable';
  view.registerImpostorPreparation();
  const late = fakeBatch('late');
  view.prepareImpostorBatch(late);
  assert.deepEqual(registered, ['early', 'early-aux', 'late', 'late-aux']);
  assert.equal(view.pendingImpostorPreparation.has(early.batch.mesh), true);
  assert.equal(view.pendingImpostorPreparation.has(late.batch.mesh), true);

  // While pending, syncPreparedImpostorBatches does not bump impostorVersion.
  view.syncPreparedImpostorBatches();
  assert.equal(view.impostorVersion, 1);
  assert.equal(view.lastUpdateKey, 'stable');

  // Once draw preparation publishes a batch, impostorVersion bumps to promote it from fallback.
  pending.delete(early.batch.mesh);
  view.syncPreparedImpostorBatches();
  assert.equal(view.impostorVersion, 2);
  assert.equal(view.lastUpdateKey, null);
  assert.equal(view.pendingImpostorPreparation.has(early.batch.mesh), false);
  assert.equal(view.pendingImpostorPreparation.has(late.batch.mesh), true);

  // Cancelling a retiring batch removes both primary and auxiliary meshes from draw preparation.
  const cancelled = [];
  view.terrainView.drawPreparation.cancel = (mesh) => {
    cancelled.push(mesh.name);
    pending.delete(mesh);
  };
  view.cancelImpostorPreparation(late);
  assert.deepEqual(cancelled, ['late', 'late-aux']);
  assert.equal(view.pendingImpostorPreparation.has(late.batch.mesh), false);
});

test('TreeLodAssembler keeps fallback proxies until an impostor batch leaves draw preparation', () => {
  const createMesh = () => {
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    geometry.setAttribute('instanceDither', new THREE.InstancedBufferAttribute(new Float32Array(12), 3));
    return new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), 4);
  };
  const near = createMesh();
  const proxy = createMesh();
  const fallback = createMesh();
  const cluster = createMesh();
  const impostorMesh = { name: 'impostor-0', userData: {} };
  let receivedRecords = null;
  const batch = {
    batch: { mesh: impostorMesh },
    setRecords(records) {
      receivedRecords = records;
      return { mode: 'gpu', requested: records.length, accepted: records.length, dropped: 0 };
    },
  };
  const pending = new Set([impostorMesh]);
  const options = {
    plan: {
      entries: [{
        chunkX: 0,
        chunkZ: 0,
        chunkDistance: 2,
        representations: [{ band: 'impostor', fade: 1, ditherDirection: 1 }],
      }],
    },
    manifestStore: {
      getOrSchedule: () => [{
        x: 10, height: 2, z: -12, scale: 1, rotationY: 0.5, prototypeIndex: 0, stableId: 't0',
      }],
      setActive: () => {},
    },
    prototypeCount: 1,
    prototypeWidth: 4,
    prototypeHeight: 8,
    impostorAtlases: [{ width: 8, height: 10, centerY: 5, radius: 5 }],
    impostorBatches: [batch],
    renderers: [[near]],
    proxyRenderers: [[proxy]],
    fallbackImpostorRenderers: [[fallback]],
    clusterRenderers: [[cluster]],
    getDrawPreparation: () => ({ pending }),
  };

  try {
    // Still compiling: route to fallback proxy and keep impostor batch empty.
    rebuildTreeLod(options);
    assert.equal(fallback.count, 1);
    assert.equal(receivedRecords.length, 0);

    // Once compiled: promote to impostor batch and clear fallback proxy.
    pending.delete(impostorMesh);
    rebuildTreeLod(options);
    assert.equal(fallback.count, 0);
    assert.equal(receivedRecords.length, 1);
  } finally {
    for (const mesh of [near, proxy, fallback, cluster]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    }
  }
});

test('applyPendingRebuild re-culls impostors even when initialInstanceUploadSlicing is disabled', () => {
  const view = Object.create(StylizedTreeView.prototype);
  const origin = { x: 0, z: 0 };
  const camera = new THREE.PerspectiveCamera(55, 1.6, 0.1, 100);
  const visibilityCalls = [];
  view.config = {
    enhancements: { initialInstanceUploadSlicing: false },
    lod: { enabled: false },
    trees: { residentRadius: 1 },
  };
  view.disposed = false;
  view.time = { value: 0 };
  view.instanceAnchor = { place: () => {} };
  view.root = {};
  view.revisionTracker = { revision: 0, windowSignature: () => '0' };
  view.manifestStore = {
    version: 0,
    get: () => [],
    schedule: () => {},
    setActive: () => {},
    flush: () => ({ completed: 0, remaining: 0 }),
  };
  view.terrainView = {
    focusChunkKey: '0:0',
    focusChunk: { chunkX: 0, chunkZ: 0 },
    floatingOrigin: { getState: () => origin },
    viewportHeight: 720,
    renderer: { domElement: { height: 720 } },
  };
  view.impostorVersion = 0;
  view.impostorBatches = [];
  view.chunkLodStates = new Map();
  view.lastLodRebuildAt = Number.NEGATIVE_INFINITY;
  view.lodRebuildIntervalMs = 33;
  view.updateImpostorVisibility = (cam, orig, ts) => visibilityCalls.push({ cam, orig, ts });

  view.update(1000, camera);
  assert.equal(visibilityCalls.length, 1);
  assert.deepEqual(view.impostorView, { camera, timestamp: 1000 });
});
