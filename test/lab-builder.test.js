import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveLabsConfig } from '../src/config/LabsConfig.js';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';
import { LabError } from '../src/labs/LabError.js';
import { LabMeshWriter } from '../src/labs/LabMeshWriter.js';
import { createLabBuilder } from '../src/labs/createLabBuilder.js';
import { createLabMesh } from '../src/labs/labMesh.js';
import { runLabJob } from '../src/labs/runLabJob.js';
import { settle } from './helpers/async.js';
import { fakeLabWorkers, quietly } from './helpers/labWorkers.js';

const near = { levels: ['near'] };
const stone = (seed) => ({ archetype: 'boulder', seed });
const made = (value = 1) => [createLabMesh('near', [{ slot: 'stone', attributes: { position: { array: Float32Array.of(0, 0, 0, value, 0, 0, 0, value, 0), itemSize: 3, normalized: false } }, index: null }])];
const seeds = (worker) => worker.jobs().map(({ input: { seed } }) => seed);

test('equal requests are built once, and each thread holds one job that runs and one that waits', async () => {
  const { workers, workerFactory } = fakeLabWorkers(), builder = createLabBuilder({ workerFactory });
  assert.equal(workers.length, 0, 'no thread before there is work');
  const all = [1, 2, 3].map((seed) => builder.build('stones', stone(seed), near)), again = builder.build('stones', { seed: 1, archetype: 'boulder' }, near);
  assert.equal(workers.length, 1);
  assert.deepEqual(seeds(workers[0]), [1, 2]);
  assert.deepEqual([builder.state.running, builder.state.queued], [2, 1]);
  const meshes = made();
  workers[0].answer(0, { meshes });
  assert.equal(await all[0], meshes);
  assert.equal(await again, meshes);
  assert.deepEqual(seeds(workers[0]), [1, 2, 3]);
  assert.equal(builder.state.bytesPending, 2 * meshes[0].bytes);
  builder.dispose();
  for (const promise of all.slice(1)) await assert.rejects(promise, { code: 'disposed' });
});

test('the nearest goes first, also when it has come nearer since', () => {
  const { workers, workerFactory } = fakeLabWorkers(), builder = createLabBuilder({ workerFactory });
  const ask = (seed, priority) => { builder.build('stones', stone(seed), { ...near, priority }).catch(() => {}); };
  ask(1, 50); ask(2, 50); ask(3, 40); ask(4, 30); ask(5, 20);
  ask(3, 10);
  workers[0].answer(0, { meshes: made() });
  builder.reprioritize(({ key, priority }) => (key.includes('"seed":4') ? 1 : priority));
  workers[0].answer(1, { meshes: made() });
  workers[0].answer(2, { meshes: made() });
  assert.deepEqual(seeds(workers[0]), [1, 2, 3, 4, 5]);
  builder.dispose();
});

test('a load may use a second thread, which rests afterwards', () => {
  const { workers, workerFactory } = fakeLabWorkers(), builder = createLabBuilder({ workerFactory, lanes: 1, loadingLanes: 2 });
  for (let seed = 1; seed <= 8; seed += 1) builder.build('stones', stone(seed), near).catch(() => {});
  assert.equal(workers.length, 1);
  builder.setLoading(true);
  assert.equal(builder.capacity, 4);
  assert.deepEqual(workers.map(seeds), [[1, 2], [3, 4]]);
  builder.setLoading(false);
  workers[1].answer(0, { meshes: made() });
  workers[1].answer(1, { meshes: made() });
  assert.deepEqual(seeds(workers[1]), [3, 4]);
  workers[0].answer(0, { meshes: made() });
  assert.deepEqual(seeds(workers[0]), [1, 2, 5]);
  builder.dispose();
});

test('a request can be taken back: unbegun work is dropped, begun work is finished for nobody', async () => {
  const { workers, workerFactory } = fakeLabWorkers(), builder = createLabBuilder({ workerFactory });
  const stops = [1, 2, 3].map(() => new AbortController());
  const all = stops.map(({ signal }, index) => builder.build('stones', stone(index), { ...near, signal }));
  for (const stop of stops) stop.abort(new Error('gone'));
  for (const promise of all) await assert.rejects(promise, /gone/);
  assert.deepEqual([builder.state.running, builder.state.queued], [2, 0]);
  workers[0].answer(0, { meshes: made() });
  workers[0].answer(1, { meshes: made() });
  assert.equal(builder.state.running, 0);
  await assert.rejects(builder.build('stones', stone(9), { ...near, signal: AbortSignal.abort(new Error('before')) }), /before/);
  builder.dispose();
});

test('a job may fail alone, and a request that cannot be sent does too', async () => {
  const { workers, workerFactory } = fakeLabWorkers(), builder = createLabBuilder({ workerFactory });
  const bad = builder.build('stones', stone(1), near), good = builder.build('stones', stone(2), near);
  workers[0].answer(0, { error: { code: 'invalid_recipe', lab: 'stones', message: 'No such stone.' } });
  await assert.rejects(bad, (error) => error instanceof LabError && error.code === 'invalid_recipe' && error.lab === 'stones');
  workers[0].answer(1, { meshes: made() });
  assert.equal((await good).length, 1);
  await assert.rejects(builder.build('stones', { make: () => {} }, near), { code: 'invalid_recipe' });
  builder.dispose();
  await assert.rejects(builder.build('stones', stone(3), near), { code: 'disposed' });
});

test('a thread that dies is replaced and its jobs are built again; after a second death they are built here', () => quietly(async () => {
  const { workers, workerFactory } = fakeLabWorkers(), builder = createLabBuilder({ workerFactory });
  const all = [1, 2, 3].map((seed) => builder.build('stones', stone(seed), near)), before = PerfCounters.get('labBuilds');
  workers[0].emit('error', { message: 'killed' });
  assert.deepEqual(seeds(workers[1]), [1, 2]);
  assert.equal(builder.state.degraded, false);
  workers[1].emit('error', { message: 'killed' });
  assert.equal(builder.state.degraded, true);
  const [first, second, third] = await Promise.all(all);
  assert.ok(first[0].bytes > 0 && second[0].bytes > 0 && third[0].bytes > 0);
  assert.equal(PerfCounters.get('labBuilds'), before + 3);
  assert.equal(workers.length, 2);
  builder.dispose();
}));

test('without workers, or where none can start, meshes are built here', () => quietly(async () => {
  for (const workerFactory of [null, () => { throw new Error('no workers'); }]) {
    const builder = createLabBuilder({ workerFactory });
    assert.equal((await builder.build('stones', stone(4), near))[0].level, 'near');
    assert.equal(builder.state.degraded, true);
    await assert.rejects(builder.build('nobody', {}, near), { code: 'unknown_lab' });
    builder.dispose();
  }
}));

test('trouble with the store is a miss, and a mesh that is not worth keeping never reaches it', async () => {
  const asked = [], store = { read: async (key) => { asked.push(key); return null; }, write: async () => { throw new Error('disk full'); } };
  const generator = { id: 'stones', generatorVersion: '1', normalize: (input) => input, generate: () => made(), keeps: ({ seed }) => seed !== 2 };
  const generators = { stones: async () => generator };
  const job = await runLabJob({ lab: 'stones', input: stone(1), ...near }, { store, generators });
  await job.keep();
  assert.equal(job.hit, false);
  assert.equal(asked.length, 1);
  await (await runLabJob({ lab: 'stones', input: stone(2), ...near }, { store, generators })).keep();
  assert.equal(asked.length, 1);
});

test('meshes are stored by a thread of their own, which holds a lane up only when it falls far behind', async () => {
  const { workers, workerFactory } = fakeLabWorkers(), here = [], store = { write: async (...order) => { here.push(order); } };
  const writer = new LabMeshWriter({ maxBytes: 1 }, store, { createWorker: workerFactory });
  const meshes = made();
  await writer.write({ id: 'a' }, meshes, 5);
  assert.equal(meshes[0].parts[0].attributes.position.array.length, 9, 'the arrays are still the lane’s');
  const [worker] = workers;
  assert.deepEqual(worker.posted.map(({ type }) => type), ['open', 'write']);
  assert.equal(worker.posted[1].generateMs, 5);
  const big = [{ ...meshes[0], bytes: 68 * 2 ** 20 }];
  let through = false;
  const slow = writer.write({ id: 'b' }, big, 5).then(() => { through = true; });
  await settle();
  assert.equal(through, false);
  worker.emit('message', { data: { size: 68 * 2 ** 20 } });
  await slow;
  worker.emit('error', {});
  await writer.write({ id: 'c' }, meshes, 5);
  assert.deepEqual(here.map(([{ id }]) => id), ['c'], 'once it is gone the lane stores them itself');
});

test('the settings are checked, and follow the processor and the address', () => {
  const source = { cache: true, lanes: 'auto', loadingLanes: 2, cacheMiB: 192, maxRecordMiB: 32, bakedSurfaces: 'files', townHouses: 'library', townCastles: 'workshop', walls: 'library', rockPacks: true, townPlants: true, valleysBiomes: [6], groveBiomes: [6], meadowFlowerBiomes: [4], wildRocks: 'lab', mining: true };
  const derivedCache = { enabled: true, persistent: { enabled: true, maxBytes: 5, highWatermark: 0.9, lowWatermark: 0.75 } };
  const resolve = (extra, around) => resolveLabsConfig({ ...source, ...extra }, { derivedCache, ...around });
  assert.deepEqual([2, 8, 9, 12, 64].map((cores) => resolve({}, { cores }).lanes), [1, 1, 2, 2, 2]);
  assert.equal(resolve({ lanes: 3 }).lanes, 3);
  assert.equal(resolve().cache.maxBytes, 192 * 2 ** 20, 'beside what the rest of the cache may take');
  for (const search of ['?labCache=0', '?ddc=0']) assert.equal(resolve({}, { search }).cache, null);
  assert.equal(resolve({ cache: false }).cache, null);
  assert.ok(resolve({ cache: false }, { search: '?labCache=1' }).cache);
  assert.equal(resolve({}, { derivedCache: { ...derivedCache, enabled: false } }).cache, null);
  assert.deepEqual(['', '?surfaces=runtime', '?surfaces=paint'].map((search) => resolve({}, { search }).bakedSurfaces), ['files', 'runtime', 'files']);
  assert.deepEqual(['', '?townHouses=workshop'].map((search) => resolve({}, { search }).townHouses), ['library', 'workshop']);
  assert.deepEqual(['', '?townCastles=library', '?townCastles=maybe'].map((search) => resolve({}, { search }).townCastles), ['workshop', 'library', 'workshop']);
  assert.deepEqual(['', '?mining=0'].map((search) => resolve({}, { search }).mining), [true, false]);
  assert.deepEqual(['', '?walls=workshop'].map((search) => resolve({}, { search }).walls), ['library', 'workshop']);
  assert.deepEqual(['', '?wildRocks=authored'].map((search) => resolve({}, { search }).wildRocks), ['lab', 'authored']);
  assert.deepEqual(['', '?rockPacks=0', '?rockPacks=1'].map((search) => resolve({}, { search }).rockPacks), [true, false, true]);
  assert.deepEqual(['', '?townPlants=0'].map((search) => resolve({}, { search }).townPlants), [true, false]);
  assert.deepEqual(['', '?meadowFlowers=0'].map((search) => resolve({}, { search }).meadowFlowerBiomes), [[4], []]);
  for (const wrong of [{ rockPacks: 'yes' }, { townPlants: 'yes' }, { cache: 'yes' }, { lanes: 0 }, { lanes: 'many' }, { cacheMiB: -1 }, { loadingLanes: 1.5 }, { bakedSurfaces: 'both' }, { townHouses: 'none' }, { townCastles: 'none' }, { walls: 'none' }, { valleysBiomes: [-1] }, { wildRocks: 'none' }, { other: 1 }]) assert.throws(() => resolve(wrong), /labs\./);
});
