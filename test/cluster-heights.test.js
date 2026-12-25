import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import { MeshoptSimplifier } from 'meshoptimizer';
import { buildOnPreparedHeights, clusterHeightPoints } from '../src/editor/stylized/hlod/ClusterHeights.js';
import { canopyStandClusterSteps } from '../src/editor/stylized/hlod/CanopyStandHlodView.js';
import { rockClusterHlodSteps } from '../src/editor/stylized/hlod/RockClusterHlodBuilder.js';
import { drainSteps, SlicedHlodBuilds } from '../src/editor/stylized/hlod/SlicedHlodBuilds.js';
import { sampleHeightVertices, verticesUnder } from '../src/editor/world/HeightVertices.js';
import { ProceduralWorldGenerator } from '../src/editor/world/ProceduralWorldGenerator.js';
import { WorkerBackedWorldStore } from '../src/editor/world/WorkerBackedWorldStore.js';
import { waitFor } from './helpers/async.js';

const TILE = 2;
const METADATA = { seed: 918273, version: 1, heightScale: 24, seaLevel: -1.5 };
const canopy = { rx: 3, rz: -2, clusterCells: 2, seaLevel: -1e3, sampleTileId: () => 7 };
const rocks = { bx: 9, bz: 4, seaLevel: -1e3, sampleTileId: () => 7,
  biomeLooks: { formations: new Float32Array(256).fill(1) } };

/** A store whose worker is `answer`, and a count of the heights the main thread generated itself. */
function world(answer = request => sampleHeightVertices(request, new ProceduralWorldGenerator(METADATA))) {
  const requests = [];
  const store = new WorkerBackedWorldStore({ chunkSize: 64, tileSize: TILE,
    generator: new ProceduralWorldGenerator(METADATA),
    chunkWorker: { request: async (x, z, options) => { requests.push(options); return answer(options); } } });
  const state = { store, requests, misses: 0 };
  store.onProceduralSamplingMiss = () => { state.misses++; };
  state.sampleHeight = (x, z) => store.sampleHeight(x / TILE, -z / TILE);
  return state;
}

async function build(state, steps, options, isCurrent = () => true) {
  const builds = new SlicedHlodBuilds();
  let done = false;
  const result = buildOnPreparedHeights({ builds, key: 'a', steps, store: state.store, isCurrent,
    options: { ...options, sampleHeight: state.sampleHeight } }).finally(() => { done = true; });
  await waitFor(() => { builds.advance(() => false); return done; }, { timeoutMs: 30000 });
  return result;
}

const alone = (steps, options, edit) => {
  const state = world();
  edit?.(state.store);
  return drainSteps(steps({ ...options, sampleHeight: state.sampleHeight }));
};

for (const [name, steps, options] of [['canopy', canopyStandClusterSteps, canopy], ['rock', rockClusterHlodSteps, rocks]]) {
  test(`a ${name} cluster takes every height from the worker and comes out the same`, async () => {
    await MeshoptSimplifier.ready;
    const state = world();
    const { value, cpuMs } = await build(state, steps, options);
    assert.ok(value);
    assert.deepEqual(value, alone(steps, options));
    assert.equal(state.misses, 0, 'no height generated on the main thread');
    assert.equal(state.requests.length, 1);
    assert.ok(cpuMs > 0);

    await build(state, steps, options);
    assert.equal(state.requests.length, 1, 'known ground is not asked for again');
  });
}

test('edited ground stays on top of the worker\'s, and undoing it reveals the generated height', async () => {
  const [x, z] = drainSteps(clusterHeightPoints(canopyStandClusterSteps, canopy));
  const cell = [Math.floor(x / TILE), Math.floor(-z / TILE)];
  const raise = store => store.setHeight(...cell, 500);
  const state = world();
  const generated = new ProceduralWorldGenerator(METADATA).sampleHeight(...cell);
  raise(state.store);
  assert.deepEqual((await build(state, canopyStandClusterSteps, canopy)).value, alone(canopyStandClusterSteps, canopy, raise));
  assert.equal(state.store.getHeight(...cell), 500);
  state.store.setHeight(...cell, generated);
  assert.equal(state.store.getHeight(...cell), generated);
});

test('without the worker the build samples its own ground, as it did before', async () => {
  for (const answer of [() => { throw new Error('worker lost'); }, () => ({ heights: new Float64Array(1), generateMs: 1 })]) {
    const state = world(answer);
    assert.deepEqual((await build(state, canopyStandClusterSteps, canopy)).value, alone(canopyStandClusterSteps, canopy));
    assert.ok(state.misses > 0);
  }
});

test('heights of a world that was replaced meanwhile are dropped', async () => {
  let reply;
  const state = world(() => new Promise(resolve => { reply = resolve; }));
  const pending = state.store.prepareHeights([10, 10]);
  await waitFor(() => reply);
  state.store.generator = new ProceduralWorldGenerator({ ...METADATA, seed: 4 });
  reply({ heights: Float64Array.of(900, 900, 900, 900), generateMs: 1 });
  assert.equal(await pending, null);
  assert.ok(state.store.getHeight(5, -5) < 900);
});

test('a cluster that is gone builds nothing further', async () => {
  const state = world();
  assert.equal((await build(state, canopyStandClusterSteps, canopy, () => false)).value, null);
  assert.equal(state.requests.length, 0);
  let current = true;
  const late = world(request => { current = false; return sampleHeightVertices(request, new ProceduralWorldGenerator(METADATA)); });
  assert.equal((await build(late, canopyStandClusterSteps, canopy, () => current)).value, null);
});

test('trees already placed bring their own heights', () => {
  const all = drainSteps(clusterHeightPoints(canopyStandClusterSteps, canopy));
  const placed = [{ x: 0, z: 0, height: 5 }];
  const some = drainSteps(clusterHeightPoints(canopyStandClusterSteps, { ...canopy,
    getCachedChunkPlacements: cx => (cx % 2 ? placed : null) }));
  assert.ok(some.length > 0 && some.length < all.length);
});

test('a missing town plan pauses the vertices and the next call carries on where it stopped', () => {
  const asked = [];
  let planned = false;
  const generator = { sampleHeight(x, z) {
    asked.push(x);
    if (x === 2 && !planned) throw Object.assign(new Error('plan'), { code: 'settlement_plan_required', settlementId: 7 });
    return x * 10 + z;
  } };
  const request = { heightVertices: Int32Array.of(1, 0, 2, 0, 3, 1) };
  assert.throws(() => sampleHeightVertices(request, generator), { code: 'settlement_plan_required' });
  planned = true;
  assert.deepEqual([...sampleHeightVertices(request, generator).heights], [10, 20, 31]);
  assert.deepEqual(asked, [1, 2, 2, 3]);
});

test('points share their corners', () => {
  assert.deepEqual([...verticesUnder([1, -1, 1.5, -1.5], 2)], [0, 0, 1, 0, 0, 1, 1, 1]);
  assert.deepEqual([...verticesUnder([1, -1], 2, x => x > 0)], [1, 0, 1, 1]);
});

test('the terrain worker answers a height request with the generator\'s own values', async () => {
  const url = new URL('../src/editor/world/worldChunk.worker.js', import.meta.url).href;
  const worker = new Worker(new URL('data:text/javascript,' + encodeURIComponent(`
    import { parentPort } from 'node:worker_threads';
    globalThis.self = { postMessage: (data, buffers) => parentPort.postMessage(data, buffers),
      addEventListener: (type, listener) => parentPort.on('message', data => listener({ data })) };
    await import(${JSON.stringify(url)});
  `)));
  try {
    const reply = once(worker, 'message');
    const heightVertices = Int32Array.of(400, -300, 401, -300, -7000, 12);
    worker.postMessage({ id: 3, request: { chunkX: null, chunkZ: null, chunkSize: 64, generator: METADATA, heightVertices } });
    const [{ id, page, error }] = await reply;
    assert.equal(error, undefined);
    assert.equal(id, 3);
    const generator = new ProceduralWorldGenerator(METADATA);
    assert.deepEqual([...page.heights], [generator.sampleHeight(400, -300), generator.sampleHeight(401, -300), generator.sampleHeight(-7000, 12)]);
  } finally {
    await worker.terminate();
  }
});
