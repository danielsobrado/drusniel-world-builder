import assert from 'node:assert/strict';
import test from 'node:test';
import { StylizedBushView } from '../src/editor/stylized/StylizedBushView.js';
import { ScatterInstanceRows } from '../src/editor/stylized/lod/ScatterInstanceRows.js';
import { buildChunkLodPlan } from '../src/editor/stylized/lod/StylizedLodRuntime.js';

function makeView() {
  let prepared = false;
  const view = Object.assign(Object.create(StylizedBushView.prototype), {
    revisionTracker: { signature: () => 'revision:0' },
    prototypes: [{}], clusterField: { signature: 'cluster:0' },
    prototypeBiomeRules: [], prototypeIndexForRoll: () => 0,
    manifestCache: new Map(), pendingManifests: new Map(), manifestVersion: 0,
    config: { bushes: { perChunk: 12, tileIds: [6], minScale: 1, maxScale: 1, radius: 0.2 } },
    terrainView: {
      worldStore: { chunkSize: 8, tileSize: 2 },
      tileMap: { get: () => 6 }, getCanonicalHeight: () => 3,
      preparedPlacement: { ensureChunk: () => prepared },
    },
    createCandidateEvaluator: () => () => ({}),
  });
  return { view, prepare: () => { prepared = true; } };
}

test('bush streaming waits for prepared terrain, resumes slices, and reuses the completed manifest', () => {
  const blockers = { signature: 'empty', placements: [] };
  const reference = makeView();
  reference.prepare();
  const expected = reference.view.manifestForChunk(0, 0, blockers);
  assert.ok(expected.length > 0);
  const actual = makeView();
  assert.equal(actual.view.manifestForChunk(0, 0, blockers), null);
  assert.equal(actual.view.pendingManifests.size, 0);
  actual.prepare();
  let result = null, slices = 0;
  while (result === null && slices++ < 200) {
    let checks = 0;
    result = actual.view.manifestForChunk(0, 0, blockers, () => ++checks > 5);
    if (result === null) {
      assert.equal(actual.view.manifestCache.size, 0);
      assert.equal(actual.view.pendingManifests.size, 1);
    }
  }
  assert.ok(slices > 1);
  assert.deepEqual(result, expected);
  assert.equal(actual.view.pendingManifests.size, 0);
  assert.strictEqual(actual.view.manifestForChunk(0, 0, blockers, () => true), result);
});

test('bush manifests share candidates across their halos and redo them after an edit', () => {
  const { view, prepare } = makeView();
  prepare();
  let calls = 0;
  view.createCandidateEvaluator = () => candidate => {
    calls++;
    return candidate.index % 2 === 0 ? true : null;
  };
  const empty = { signature: 'empty', placements: [] };
  const center = view.manifestForChunk(0, 0, empty);
  assert.equal(calls, 108);
  const neighbor = view.manifestForChunk(1, 0, empty);
  assert.equal(calls, 144);
  assert.ok(neighbor.length > 0);
  const bush = center[0];
  const blocked = { signature: 'rock', placements: [{ x: bush.x, z: bush.z, radius: 0.3 }] };
  assert.ok(view.manifestForChunk(0, 0, blocked).every(placement => placement.stableId !== bush.stableId));
  assert.equal(calls, 144);

  view.revisionTracker = { revision: 1, signature: () => 'revision:1' };
  assert.deepEqual(view.manifestForChunk(1, 0, empty), neighbor);
  assert.equal(calls, 252);
});

test('bush placement reuses habitat for species and density, including at sparse riverbanks', () => {
  const { view } = makeView();
  view.createCandidateEvaluator = StylizedBushView.prototype.createCandidateEvaluator;
  view.config.trees = {};
  view.config.bushes.densityByTile = { 6: 0.05 };
  view.clusterField.sample = () => ({ density: 0.5, edge: 0.2 });
  view.prototypeIndexForRoll = () => 0;
  view.prototypeIndexForRoll.usesCanopy = true;
  let samples = 0;
  const field = { sample: () => {
    samples++;
    return { patchId: 'woods', patchCoverage: 0.9, patchEdge: 0.1, waterDistance: 1 };
  } };
  const options = view.manifestOptions(0, 0, { placements: [] }, field);
  for (const x of [4, 8, 12]) {
    assert.equal(options.prototypeIndexForRoll(0.5, 6, x, 2), 0);
    assert.equal(options.candidateEvaluator({ x, z: 2, tileId: 6, priority: 0.25 }), null);
  }
  assert.equal(samples, 3);
});

test('a bush rebuild that outlasts the cross-fade publishes the newest LOD plan', () => {
  const focus = { chunkX: 1, chunkZ: 0 };
  const transitionStates = new Map();
  const planAt = (at, timestamp) => buildChunkLodPlan({
    focus: at, radius: 3, chunkWorldSize: 16, floatingOrigin: { getState: () => ({ x: 0, z: 0 }) },
    camera: null, viewportHeight: 720, objectHeight: 2,
    thresholds: { nearPixels: 12, proxyPixels: 3, impostorPixels: 1, clusterPixels: 0.5, hysteresisRatio: 0.15 },
    // Without a camera every chunk outside the forced near ring is culled.
    radii: { meshRadius: 1, proxyRadius: 2, impostorRadius: 2, clusterRadius: 2, forceNearWithinMeshRadius: true },
    transitionStates, timestamp, transitionMs: 220,
  });
  planAt({ chunkX: 0, chunkZ: 0 }, 0);
  planAt({ chunkX: 0, chunkZ: 0 }, 300);
  const captured = planAt(focus, 1000);
  const settled = planAt(focus, 1300);

  const { view } = makeView();
  let incomingReady = false;
  const requested = new Set();
  view.terrainView.preparedPlacement.ensureChunk = (chunkX, chunkZ) => {
    requested.add(`${chunkX}:${chunkZ}`);
    return incomingReady || chunkX !== 2;
  };
  Object.assign(view.terrainView, { focusChunk: focus, floatingOrigin: { getState: () => ({ x: 0, z: 0 }) } });
  Object.assign(view, {
    root: {}, meshes: [], proxyMeshes: [], proxyPrototypes: [], placements: [],
    instanceAnchor: { x: 0, z: 0, follow() {}, place() {} },
    instanceRows: new ScatterInstanceRows('bush', () => ({}), () => ({})),
  });
  view.clusterField.stats = { builds: 0, cacheHits: 0 };
  const request = (updateKey, plan) => ({ key: updateKey, updateKey, focus, placementRadius: 3, plan, rockSource: null });

  // Chunk 2:0 enters the near ring at fade 0, so the captured plan does not draw it yet.
  view.pendingRebuild = request('crossing', captured);
  assert.equal(view.applyPendingRebuild(), false);
  assert.equal(view.instanceRows.chunks.size, 0);
  assert.ok(requested.has('2:1'), 'a pending chunk must not prevent later requests in the same plan');

  view.pendingRebuild = request('settled', settled);
  incomingReady = true;
  assert.equal(view.applyPendingRebuild(), true);
  assert.deepEqual(view.instanceRows.chunks.get('2:0').representations,
    [{ band: 'near', fade: 1, ditherDirection: 1 }]);
  assert.equal(view.instanceRows.chunks.has('-1:0'), false, 'the chunk behind has left the near ring');
});
