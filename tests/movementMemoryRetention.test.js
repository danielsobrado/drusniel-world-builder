import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { disposeRenderableObject, geometryByteLength } from '../src/render/disposeRenderableObject.js';
import { PathBridgeView } from '../src/editor/stylized/path/PathBridgeView.js';
import { SettlementSkyline } from '../src/editor/world/settlements/view/SettlementSkyline.js';
import { PreparedPlacementStore } from '../src/editor/world/PreparedPlacementStore.js';
import { InfiniteWorldStore } from '../src/editor/world/InfiniteWorldStore.js';
import { TerrainMaterialBakeCache } from '../src/editor/materials/TerrainMaterialBakeCache.js';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';
import { withSceneWarmup } from '../src/render/preparation/SceneWarmup.js';
import {
  bindDrawPreparation,
  registerDeferredDraw,
  trackInitialInstanceMesh,
} from '../src/render/preparation/InitialInstancePreparation.js';

function makeIndexedTriangleGeometry(verts = 12) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts * 3), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(verts * 3), 3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(verts), 1));
  return geometry;
}

describe('Movement memory retention fixes and QA counters', () => {
  it('disposeRenderableObject dispatches dispose on plain Mesh, cancels drawPreparation, and accounts bytes', () => {
    PerfCounters.reset();
    const parent = new THREE.Group();
    const geometry = makeIndexedTriangleGeometry(16);
    const expectedBytes = geometryByteLength(geometry);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    parent.add(mesh);

    let meshDisposed = 0;
    let geomDisposed = 0;
    const cancelled = [];
    mesh.addEventListener('dispose', () => { meshDisposed += 1; });
    geometry.addEventListener('dispose', () => { geomDisposed += 1; });

    const freed = disposeRenderableObject(mesh, {
      drawPreparation: { cancel: (obj) => cancelled.push(obj) },
    });

    assert.equal(freed, expectedBytes);
    assert.ok(expectedBytes > 0);
    assert.equal(mesh.parent, null);
    assert.equal(meshDisposed, 1, 'plain THREE.Mesh must dispatch dispose so WebGPURenderer releases RenderObjects');
    assert.equal(geomDisposed, 1);
    assert.deepEqual(cancelled, [mesh]);
    assert.equal(PerfCounters.get('renderableObjectsDisposed'), 1);
    assert.equal(PerfCounters.get('renderableDisposedGeometryBytes'), expectedBytes);
  });

  it('PathBridgeView dispatches dispose and cancels drawPreparation when replacing or disposing its batch mesh', () => {
    PerfCounters.reset();
    const scene = new THREE.Scene();
    const cancelled = [];
    const registered = [];
    const terrainView = {
      floatingOrigin: { getState: () => ({ x: 0, z: 0 }) },
      drawPreparation: {
        register: (m) => registered.push(m),
        cancel: (m) => cancelled.push(m),
      },
    };
    const view = new PathBridgeView({ scene, terrainView, sampler: () => ({ tileId: 1, height: 0 }) });
    view.materials.load = () => Promise.resolve();
    const bridge = {
      startX: 4, startZ: 10, midX: 10, midZ: 10, length: 12, halfWidth: 1.5,
      dirX: 1, dirZ: 0, perpX: 0, perpZ: 1,
      deckA: 2, deckB: 2, groundA: 1.5, groundB: 1.5, waterSurface: 0.5, bedY: 0, archRise: 0.4,
    };

    view.residency.cells.set('0:0', [bridge]);
    view.write();
    const firstMesh = view.mesh;
    assert.ok(firstMesh);
    assert.ok(Number.isFinite(firstMesh.geometry.boundingSphere.radius));
    assert.equal(PerfCounters.get('pathBridgeMeshesCreated'), 1);
    assert.equal(PerfCounters.get('pathBridgeMeshesDisposed'), 0);

    let firstMeshDisposed = 0;
    firstMesh.addEventListener('dispose', () => { firstMeshDisposed += 1; });

    // Trigger replacement
    view.residency.cells.set('0:1', [{ ...bridge, startX: 34, midX: 40 }]);
    view.write();
    const secondMesh = view.mesh;
    assert.ok(secondMesh && secondMesh !== firstMesh);
    assert.equal(firstMeshDisposed, 1, 'retired bridge mesh must dispatch dispose');
    assert.equal(cancelled.includes(firstMesh), true, 'retired bridge mesh must be cancelled from drawPreparation');
    assert.equal(PerfCounters.get('pathBridgeMeshesCreated'), 2);
    assert.equal(PerfCounters.get('pathBridgeMeshesDisposed'), 1);

    let secondMeshDisposed = 0;
    secondMesh.addEventListener('dispose', () => { secondMeshDisposed += 1; });
    view.dispose();
    assert.equal(secondMeshDisposed, 1, 'dispose() must dispatch dispose on active bridge mesh');
    assert.equal(cancelled.includes(secondMesh), true);
    assert.equal(PerfCounters.get('pathBridgeMeshesDisposed'), 2);
  });

  it('SettlementSkyline dispatches dispose on eviction, cancelled staged install, and clear()', () => {
    PerfCounters.reset();
    const scene = new THREE.Scene();
    const cancelled = [];
    const drawPrep = { settings: { enabled: false }, cancel: (m) => cancelled.push(m) };
    const skyline = new SettlementSkyline({ scene, getDrawPreparation: () => drawPrep });

    const arrays = {
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      colors: new Float32Array([1, 1, 1, 1, 1, 1, 1, 1, 1]),
      normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]),
      indices: new Uint16Array([0, 1, 2]),
      sphere: { center: [0, 0, 0], radius: 2 },
    };

    // 1. Install town 1 to completion, then evict via refresh(null, ...)
    const job1 = skyline.install(1, arrays, { x: 100, z: 100 });
    while (!job1.next().done) { /* drain */ }
    const mesh1 = skyline.towns.get(1)?.mesh;
    assert.ok(mesh1);
    let mesh1Disposed = 0;
    mesh1.addEventListener('dispose', () => { mesh1Disposed += 1; });

    skyline.refresh(null, { x: 0, z: 0 }, 2);
    assert.equal(skyline.towns.size, 0);
    assert.equal(mesh1Disposed, 1, 'evicted skyline mesh must dispatch dispose');
    assert.equal(cancelled.includes(mesh1), true);
    assert.equal(PerfCounters.get('settlementSkylinesDisposed'), 1);

    // 2. Start staged install for town 2 and cancel before publication
    const stagedDrawPrep = {
      settings: { enabled: true },
      requestMaterial() {},
      isMaterialReady() { return false; },
      register() {},
      request() {},
      isReady() { return false; },
      isPrepared() { return false; },
      cancel: (m) => cancelled.push(m),
    };
    const skyline2 = new SettlementSkyline({ scene, getDrawPreparation: () => stagedDrawPrep });
    const job2 = skyline2.install(2, arrays, { x: 200, z: 200 });
    for (let i = 0; i < 6; i += 1) job2.next();
    const stagedMesh = skyline2.staged.get(2)?.mesh;
    assert.ok(stagedMesh);
    let stagedDisposed = 0;
    stagedMesh.addEventListener('dispose', () => { stagedDisposed += 1; });
    job2.return();
    assert.equal(stagedDisposed, 1, 'cancelled staged skyline mesh must dispatch dispose');
    assert.equal(skyline2.towns.has(2), false);
    skyline2.dispose();

    // 3. Install town 3 and clear()
    const job3 = skyline.install(3, arrays, { x: 300, z: 300 });
    while (!job3.next().done) { /* drain */ }
    const mesh3 = skyline.towns.get(3)?.mesh;
    let mesh3Disposed = 0;
    mesh3.addEventListener('dispose', () => { mesh3Disposed += 1; });
    skyline.clear();
    assert.equal(mesh3Disposed, 1, 'clear() must dispatch dispose on resident skyline meshes');
    skyline.dispose();
  });

  it('PreparedPlacementStore clears dequeued slots, drops stale/failed results, and reports queue/pinned bytes', async () => {
    PerfCounters.reset();
    let resolveA;
    let rejectB;
    const cancelled = [];
    const worldStore = {
      chunkSize: 64,
      tileSize: 2,
      revision: 1,
      tileOverrides: new Map(),
      heightOverrides: new Map(),
      generator: { toMetadata: () => ({ seed: 1 }) },
      installPreparedSamples() {},
      chunkWorker: {
        request(x, z) {
          if (x === 0 && z === 0) return new Promise((res) => { resolveA = res; });
          if (x === 1 && z === 0) return new Promise((_, rej) => { rejectB = rej; });
          return Promise.resolve({
            chunkX: x, chunkZ: z, arrayBytes: 4096,
            tiles: new Uint8Array(1), canonicalHeights: new Float64Array(1), fields: {},
          });
        },
        cancel(x, z, ns) { cancelled.push(`${ns}${x}:${z}`); },
        reprioritize() {},
      },
    };
    let rev = 1;
    const revisions = { signature: () => `sig-${rev}` };
    const store = new PreparedPlacementStore({
      worldStore,
      revisionTracker: revisions,
      config: { trees: {}, rocks: {}, water: {}, path: {} },
    });

    store.setWindow(0, 0, 1);
    store.request(0, 0, 0);
    store.request(1, 0, 0);
    store.request(-1, 0, 0);

    // Failed preparation clears pending cleanly
    rejectB(new Error('worker boom'));
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(store.pending.has('1:0'), false);

    // Stale result when signature changes before flush
    resolveA({
      chunkX: 0, chunkZ: 0, arrayBytes: 8192,
      tiles: new Uint8Array(1), canonicalHeights: new Float64Array(1), fields: {},
    });
    await Promise.resolve();
    await Promise.resolve();

    // Yield after first item so completedHead === 1 while queue still has item 1
    let steps = 0;
    store.flush(() => steps++ >= 1);
    assert.equal(store.completed[0], null, 'processed completed queue slot must be nulled before compaction');
    assert.equal(PerfCounters.get('placementCompletedQueueEntries'), 1);
    assert.equal(PerfCounters.get('placementCompletedQueueBytes'), 8192);
    assert.ok(PerfCounters.get('placementCompletedOldestMs') >= 0);

    // Bump revision so remaining queued item (0:0) is stale on flush
    rev = 2;
    store.flush();
    assert.equal(PerfCounters.get('placementStaleResults'), 1);
    assert.equal(PerfCounters.get('placementCompletedQueueEntries'), 0);
    assert.equal(PerfCounters.get('placementCompletedQueueBytes'), 0);
    assert.equal(PerfCounters.get('placementPinnedEntries'), 1);
    assert.equal(PerfCounters.get('placementPinnedBytes'), 4096);

    store.dispose();
  });

  it('TerrainMaterialBakeCache tracks retiredBytes and InfiniteWorldStore reports generated cache bytes', async () => {
    PerfCounters.reset();
    const cache = new TerrainMaterialBakeCache({
      config: {
        cache: { maxEntries: 2, maxBytes: 1024 * 1024, staleWhileRevalidate: false },
        fallback: { allowStale: false },
      },
    });
    const d1 = { key: '0:0:v1', slotKey: '0:0' };
    const d2 = { key: '0:0:v2', slotKey: '0:0' };
    const l1 = await cache.acquire(d1, () => ({ value: {}, byteLength: 1000 }));
    assert.equal(cache.getStats().retiredBytes, 0);
    const l2 = await cache.acquire(d2, () => ({ value: {}, byteLength: 2000 }));
    assert.equal(cache.getStats().retiredBytes, 1000);
    l1.release();
    l2.release();
    cache.dispose();
    assert.equal(cache.getStats().retiredBytes, 0);

    const world = new InfiniteWorldStore({ chunkSize: 16, tileSize: 2 });
    world.getTile(0, 0);
    world.getHeight(0, 0);
    assert.equal(PerfCounters.get('worldGeneratedTileCacheBytes'), 16 * 16 * 2);
    assert.equal(PerfCounters.get('worldGeneratedHeightCacheBytes'), 16 * 16 * 9);
  });

  it('withSceneWarmup defers dormant InstancedMeshes and registerDeferredDraw routes them to StreamedDrawPreparation', () => {
    const scene = new THREE.Scene();
    const mat = new THREE.MeshBasicMaterial();
    const dormant = new THREE.InstancedMesh(makeIndexedTriangleGeometry(4), mat, 8);
    dormant.name = 'stylized-groundDetail-0';
    dormant.count = 0;
    dormant.visible = false;
    const active = new THREE.InstancedMesh(makeIndexedTriangleGeometry(4), mat, 8);
    active.name = 'stylized-groundDetail-1';
    active.count = 3;
    active.visible = true;
    scene.add(dormant, active);

    let dormantVisibleDuringWarmup = null;
    let dormantCountDuringWarmup = null;
    let activeVisibleDuringWarmup = null;
    withSceneWarmup(scene, () => {
      dormantVisibleDuringWarmup = dormant.visible;
      dormantCountDuringWarmup = dormant.count;
      activeVisibleDuringWarmup = active.visible;
    }, { shouldDefer: (o) => o.isInstancedMesh && o.count === 0 });

    assert.equal(dormantVisibleDuringWarmup, false);
    assert.equal(dormantCountDuringWarmup, 0);
    assert.equal(dormant.userData.deferInitialPreparation, true);
    assert.equal(activeVisibleDuringWarmup, true);
    assert.equal(active.userData.deferInitialPreparation, undefined);

    const renderer = {};
    const registered = [];
    const release = bindDrawPreparation(renderer, { register: (m) => registered.push(m) });
    trackInitialInstanceMesh(dormant, renderer);
    registerDeferredDraw(dormant);
    assert.deepEqual(registered, [dormant]);
    release();
    mat.dispose();
    dormant.geometry.dispose();
    active.geometry.dispose();
  });
});
