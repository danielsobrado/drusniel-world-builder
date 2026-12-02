import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';

import { stagedDrawPublication, WAIT_FOR_DRAW_PREPARATION } from '../src/render/preparation/StagedDrawPublication.js';
import {
  bindDrawPreparation,
  trackInitialInstanceMesh,
  registerDeferredDraw,
  cancelInitialInstanceDraw,
} from '../src/render/preparation/InitialInstancePreparation.js';
import { StagedGeometryUploads } from '../src/render/preparation/StagedGeometryUploads.js';
import { BudgetedAttributeInitialization } from '../src/render/preparation/BudgetedAttributeInitialization.js';
import { StreamedTextureWarmup } from '../src/render/preparation/StreamedTextureWarmup.js';
import { PreparedPlacementStore } from '../src/editor/world/PreparedPlacementStore.js';
import { UrlWorldContentProvider } from '../src/editor/world/WorldContentProvider.js';
import { WorldChunkWorkerClient } from '../src/editor/world/WorldChunkWorkerClient.js';
import { InfiniteWorldStore } from '../src/editor/world/InfiniteWorldStore.js';
import { ProceduralWorldGenerator } from '../src/editor/world/ProceduralWorldGenerator.js';
import { SettlementDrawGroups } from '../src/editor/world/settlements/view/SettlementDrawGroups.js';
import { settlementSiteDrawn } from '../src/editor/world/settlements/view/SettlementSelection.js';
import { SettlementMeshWorkerClient } from '../src/editor/world/settlements/view/SettlementMeshWorkerClient.js';
import { SettlementMaterialCanon } from '../src/editor/world/settlements/view/SettlementMaterialCanon.js';

const settle = () => new Promise(resolve => setImmediate(resolve));

test('stagedDrawPublication exits and detaches its stage when preparation is disposed', () => {
  const parent = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  let cancelled = 0;
  const preparation = {
    settings: { enabled: true },
    disposed: false,
    requestMaterial() {},
    isMaterialReady() { return false; },
    cancel() { cancelled += 1; },
  };
  const job = stagedDrawPublication(parent, [mesh], preparation);
  assert.equal(job.next().value, WAIT_FOR_DRAW_PREPARATION);
  assert.equal(parent.children.length, 1);

  preparation.disposed = true;
  assert.equal(job.next().done, true);
  assert.equal(parent.children.length, 0, 'stage group is detached on disposal');
  assert.equal(mesh.parent, null);
  assert.equal(cancelled, 1);

  // Starting with an already-disposed preparation returns immediately without attaching.
  const immediate = stagedDrawPublication(parent, [mesh], preparation);
  assert.equal(immediate.next().done, true);
  assert.equal(parent.children.length, 0);
  mesh.geometry.dispose();
  mesh.material.dispose();
});

test('cancelInitialInstanceDraw cancels deferred draws even when initialInstanceBudget is unbound', () => {
  const renderer = {};
  const registered = [];
  const cancelled = [];
  const release = bindDrawPreparation(renderer, {
    register(mesh) { registered.push(mesh); },
    cancel(mesh) { cancelled.push(mesh); },
  });
  try {
    const geometry = new THREE.BoxGeometry();
    const material = new THREE.MeshBasicMaterial();
    const mesh = new THREE.InstancedMesh(geometry, material, 4);
    trackInitialInstanceMesh(mesh, renderer);
    registerDeferredDraw(mesh);
    assert.deepEqual(registered, [mesh]);
    cancelInitialInstanceDraw(mesh);
    assert.deepEqual(cancelled, [mesh]);
    geometry.dispose();
    material.dispose();
    mesh.dispose();
  } finally {
    release();
  }
});

test('StagedGeometryUploads omits empty job maps and cleans up remaining buffers if adopt throws', () => {
  globalThis.GPUBufferUsage ??= { VERTEX: 0x20, INDEX: 0x10, STORAGE: 0x80, COPY_SRC: 0x04, COPY_DST: 0x08 };
  const destroyed = [];
  const dataMap = new WeakMap();
  let updateCalls = 0;
  const renderer = {
    backend: {
      isWebGPUBackend: true,
      device: {
        createBuffer(desc) {
          const buf = { ...desc, destroy() { destroyed.push(buf); } };
          return buf;
        },
        queue: { writeBuffer() {} },
      },
      get(attr) {
        let data = dataMap.get(attr);
        if (!data) dataMap.set(attr, data = {});
        return data;
      },
    },
    _attributes: {
      has() { return false; },
      update() {
        updateCalls += 1;
        if (updateCalls === 1) throw new Error('attribute update failed');
      },
    },
  };
  const uploads = new StagedGeometryUploads(renderer);
  // Small mesh (< 256 KB) produces no stageable entries and must not leave an empty Map in jobs.
  const small = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const smallResult = uploads.advance(small, 1024 * 1024, null);
  assert.equal(smallResult.ready, true);
  assert.equal(uploads.jobs.has(small), false, 'no empty job Map retained for unstageable mesh');

  // Large mesh with two >256 KB attributes: failing update() on the first cleans up the second too.
  const bigGeo = new THREE.BufferGeometry();
  bigGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(100_000 * 3), 3));
  bigGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(100_000 * 3), 3));
  const big = new THREE.Mesh(bigGeo, new THREE.MeshBasicMaterial());
  const res = uploads.advance(big, 10 * 1024 * 1024, null);
  assert.equal(res.ready, true);
  assert.ok(uploads.detachedBytes > 0);
  assert.throws(() => uploads.adopt(big), /attribute update failed/);
  assert.equal(uploads.jobs.has(big), false);
  assert.equal(uploads.detachedBytes, 0);
  assert.equal(destroyed.length, 2, 'both detached GPU buffers are destroyed on adopt failure');
  small.geometry.dispose(); small.material.dispose();
  bigGeo.dispose(); big.material.dispose();
});

test('BudgetedAttributeInitialization destroys the GPU buffer if manager.update throws', () => {
  globalThis.GPUBufferUsage ??= { VERTEX: 0x20, COPY_SRC: 0x04, COPY_DST: 0x08 };
  let destroyed = 0;
  const data = {};
  const renderer = {
    backend: {
      isWebGPUBackend: true,
      device: {
        createBuffer() { return { destroy() { destroyed += 1; } }; },
        queue: { writeBuffer() {} },
      },
      get() { return data; },
    },
    _attributes: {
      update() { throw new Error('manager update failed'); },
    },
  };
  const init = new BudgetedAttributeInitialization(renderer);
  const attr = new THREE.InstancedBufferAttribute(new Float32Array(16), 4);
  assert.throws(() => init.advance([attr], 1024), /manager update failed/);
  assert.equal(destroyed, 1);
  assert.equal(data.buffer, undefined);
  assert.equal(init.jobs.size, 0);
});

test('StreamedTextureWarmup.cancel keeps shared staged textures alive for other active mesh jobs', () => {
  const cancelledTextures = [];
  const warmup = new StreamedTextureWarmup({ initTexture() {} });
  warmup.staged = { cancel(tex) { cancelledTextures.push(tex); }, dispose() {} };
  const sharedTexture = new THREE.Texture();
  const meshA = {}, meshB = {};
  warmup.jobs.set(meshA, { material: null, textures: [sharedTexture], index: 0 });
  warmup.jobs.set(meshB, { material: null, textures: [sharedTexture], index: 0 });

  warmup.cancel(meshA);
  assert.deepEqual(cancelledTextures, [], 'shared texture is still used by meshB');
  warmup.cancel(meshB);
  assert.deepEqual(cancelledTextures, [sharedTexture], 'texture cancels once last user cancels');
  sharedTexture.dispose();
});

test('PreparedPlacementStore rejects stale generator results and purges cancelled completed pages', async () => {
  const resolvers = new Map();
  const world = {
    chunkSize: 8,
    tileSize: 2,
    revision: 0,
    generator: { id: 'gen-1' },
    tileOverrides: new Map(),
    heightOverrides: new Map(),
    chunkWorker: {
      request(x, z) {
        return new Promise((resolve) => {
          resolvers.set(`${x}:${z}`, resolve);
        });
      },
      cancel() {},
      reprioritize() {},
    },
    subscribe() { return () => {}; },
    installPreparedSamples() {},
  };
  const store = new PreparedPlacementStore({
    worldStore: world,
    revisionTracker: { signature: () => 'sig-1' },
    config: { trees: {}, rocks: {}, regionalPlacement: null, preparedPlacementCache: { maxEntries: 16 } },
    limit: 16,
  });
  try {
    store.setWindow(0, 0, 1);
    store.request(0, 0, 0);
    store.request(1, 0, 0);

    // Resolve (1,0) into completed queue, then move window away so (1,0) is out of window.
    resolvers.get('1:0')({ key: '1:0', chunkX: 1, chunkZ: 0, arrayBytes: 4096, forestSamples: [], rockNodes: [] });
    await settle();
    assert.equal(store.completed.length, 1);
    store.setWindow(10, 10, 1);
    assert.equal(store.completed.length, 0, 'out-of-window completed page is purged immediately');

    // Request (10,10), then swap world.generator (setBaseTerrain) before it resolves.
    store.request(10, 10, 0);
    world.generator = { id: 'gen-2' };
    resolvers.get('10:10')({ key: '10:10', chunkX: 10, chunkZ: 10, arrayBytes: 4096, forestSamples: [], rockNodes: [] });
    await settle();
    store.flush();
    assert.equal(store.entries.size, 0, 'stale generator completion must not enter cache');
  } finally {
    store.dispose();
  }
});

test('UrlWorldContentProvider.dispose clears timers immediately and prevents deferred fetch', async () => {
  let fetchCalls = 0;
  const provider = new UrlWorldContentProvider({
    baseUrl: 'https://example.invalid',
    requestTimeoutMs: 60_000,
    fetchImpl() {
      fetchCalls += 1;
      return new Promise(() => {});
    },
  });

  // Synchronous dispose before microtask prevents fetchImpl from being called.
  const immediate = provider.getChunk('w', 0, 0);
  provider.dispose();
  await assert.rejects(immediate, /disposed/);
  assert.equal(fetchCalls, 0);

  // Dispose while fetch is hanging rejects immediately instead of waiting 60s for timeout.
  const provider2 = new UrlWorldContentProvider({
    baseUrl: 'https://example.invalid',
    requestTimeoutMs: 60_000,
    fetchImpl() {
      fetchCalls += 1;
      return new Promise(() => {});
    },
  });
  const pending = provider2.getChunk('w', 1, 0);
  await settle();
  assert.equal(fetchCalls, 1);
  provider2.dispose();
  await assert.rejects(pending, /disposed/);
  assert.equal(provider2.activeRequests.size, 0);
});

test('WorldChunkWorkerClient cancels duplicate queued keys and clears references on dispose', async () => {
  const previousWorker = globalThis.Worker;
  globalThis.Worker = class FakeWorker {
    addEventListener() {}
    postMessage() {}
    terminate() {}
  };
  try {
    const client = new WorldChunkWorkerClient({
      chunkSize: 8,
      tileSize: 2,
      generator: new ProceduralWorldGenerator(),
      workerCount: 1,
      maxInFlightPerWorker: 1,
    });
    // Occupy the single in-flight slot so subsequent requests stay queued.
    const inFlight = client.request(0, 0);
    const firstQueued = client.request(1, 0);
    const secondQueued = client.request(1, 0);
    await assert.rejects(firstQueued, (err) => err?.cancelled === true);
    assert.equal(client.queue.length, 1, 'duplicate queued job is removed instead of stranded');

    client.dispose();
    await assert.rejects(inFlight, /disposed/);
    await assert.rejects(secondQueued, /disposed/);
    assert.equal(client.settlementWorker, null);
    assert.equal(client.settlementConnections, null);
    assert.equal(client.onWorkersChanged, null);
    assert.equal(client.baseTerrain, null);
    assert.equal(client.waterPreparation, null);
  } finally {
    if (previousWorker === undefined) delete globalThis.Worker;
    else globalThis.Worker = previousWorker;
  }
});

test('InfiniteWorldStore procedural memo does not cache authored overrides from preparedPlacementSamples', () => {
  const store = new InfiniteWorldStore({
    chunkSize: 4,
    tileSize: 2,
    generator: new ProceduralWorldGenerator({ seed: 42 }),
  });
  const proceduralTile = store.generator.sampleTile(0, 0);
  const proceduralHeight = store.generator.sampleHeight(0, 0);
  const authoredTile = (proceduralTile + 1) % 12;
  const authoredHeight = proceduralHeight + 25;

  store.tileOverrides.set('0:0', authoredTile);
  store.heightOverrides.set('0:0', authoredHeight);

  const tiles = new Uint8Array(16).fill(proceduralTile);
  tiles[0] = authoredTile;
  const canonicalHeights = new Float32Array(25).fill(proceduralHeight);
  canonicalHeights[0] = authoredHeight;
  store.preparedPlacementSamples = {
    get(cx, cz) {
      return cx === 0 && cz === 0 ? { tiles, canonicalHeights } : null;
    },
  };

  assert.equal(store.generatedTile(0, 0), proceduralTile);
  assert.equal(store.generatedHeight(0, 0), proceduralHeight);
  store.clearOverrides();
  assert.equal(store.generatedTile(0, 0), proceduralTile);
  assert.equal(store.generatedHeight(0, 0), proceduralHeight);
});

test('SettlementDrawGroup mirrors sliced GPU updates via groupRevision even when attribute.version is unchanged', () => {
  const renderer = { backend: { isWebGPUBackend: true }, hasFeature: name => name === 'indirect-first-instance' };
  const root = new THREE.Group();
  const groups = new SettlementDrawGroups({ root, renderer });
  const source = new THREE.MeshStandardNodeMaterial();
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  geometry.setAttribute('instanceDither', new THREE.InstancedBufferAttribute(new Float32Array(4 * 3), 3));
  const mesh = new THREE.InstancedMesh(geometry, source, 4);
  mesh.instanceMatrix = new THREE.StorageInstancedBufferAttribute(mesh.instanceMatrix.array, 16);
  mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(5, 0, 0));
  mesh.count = 1;
  mesh.matrixAutoUpdate = false;
  root.add(mesh);

  groups.add(mesh);
  groups.update(null, null);
  const [group] = groups.groups.values();
  assert.equal(group.mesh.instanceMatrix.array[12], 5);

  // Simulate sliced GPU commit: writes CPU array without bumping instanceMatrix.version, bumps groupRevision.
  mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(19, 0, 0));
  mesh.userData.groupRevision = (mesh.userData.groupRevision ?? 0) + 1;
  groups.update(null, null);
  assert.equal(group.mesh.instanceMatrix.array[12], 19);

  groups.dispose();
  geometry.dispose();
  source.dispose();
  mesh.dispose();
});

test('settlementSiteDrawn stays true while a replacement tier stages over a live previous tier', () => {
  const root = new THREE.Group();
  const liveMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4);
  liveMesh.count = 2;
  liveMesh.visible = true;
  root.add(liveMesh);
  const previousTier = { meshes: [liveMesh] };
  const stagedTier = {
    meshes: [new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 8)],
    publication: { previous: previousTier, prepared: false, rowsReady: false },
  };
  const view = {
    root,
    cameraMatrix: null,
    pool: { get: () => ({ near: stagedTier }) },
  };
  const site = {
    surfaces: {},
    job: null,
    pavingReady: true,
    buildingCoverage: { complete: true, required: new Map([['house-0', new Set(['near'])]]) },
  };
  assert.equal(settlementSiteDrawn(view, site), true);

  // Initial build (no previous tier) must still report false.
  stagedTier.publication.previous = null;
  assert.equal(settlementSiteDrawn(view, site), false);

  liveMesh.geometry.dispose(); liveMesh.material.dispose(); liveMesh.dispose();
  stagedTier.meshes[0].geometry.dispose(); stagedTier.meshes[0].material.dispose(); stagedTier.meshes[0].dispose();
});

test('SettlementMeshWorkerClient removes pending entry if postMessage throws synchronously', async () => {
  const client = new SettlementMeshWorkerClient({
    workerFactory() {
      return {
        addEventListener() {},
        postMessage() { throw new Error('clone failed'); },
        terminate() {},
      };
    },
  });
  await assert.rejects(client.build({}, 'house', 0), /clone failed/);
  assert.equal(client.inFlight, 0);
  client.dispose();
});

test('SettlementMaterialCanon disposes canonical materials on final release and clear', () => {
  const canon = new SettlementMaterialCanon();
  let disposedA = 0;
  let disposedB = 0;
  const matA = new THREE.MeshStandardNodeMaterial({ color: '#884422' });
  matA.dispose = () => { disposedA += 1; };
  const matB = new THREE.MeshStandardNodeMaterial({ color: '#224488' });
  matB.dispose = () => { disposedB += 1; };

  canon.adopt('owner1', { roof: matA }, true);
  canon.adopt('owner2', { roof: new THREE.MeshStandardNodeMaterial({ color: '#884422' }) }, true);
  canon.adopt('owner3', { roof: matB }, true);

  canon.release('owner1');
  assert.equal(disposedA, 0, 'still referenced by owner2');
  canon.release('owner2');
  assert.equal(disposedA, 1, 'disposed when last owner releases');
  canon.clear();
  assert.equal(disposedB, 1, 'clear disposes remaining canonical materials');
});
