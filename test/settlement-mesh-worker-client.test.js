import assert from 'node:assert/strict';
import test from 'node:test';
import { SettlementMeshWorkerClient } from '../src/editor/world/settlements/view/SettlementMeshWorkerClient.js';
import { fakeLabWorkers, quietly } from './helpers/labWorkers.js';

const mesh = (level, archetype) => ({ level, parts: [{ slot: level }], bytes: 1, ...(archetype && { meta: { archetype, houseLod: null } }) });
const FROSTGARD = { key: 'granite-slate' };

test('a request resolves with the data the worker answers for its id', async () => {
  const { workers, workerFactory } = fakeLabWorkers();
  const client = new SettlementMeshWorkerClient({ workerFactory });
  const first = client.build(FROSTGARD, 'house', 0);
  const second = client.build(FROSTGARD, 'tower', 0);
  assert.equal(client.inFlight, 2);
  assert.equal(client.capacity, 2);
  const [worker] = workers;
  assert.deepEqual(worker.jobs().map(({ lab, input: { kind }, levels }) => [lab, kind, levels]), [['workshop', 'house', ['near', 'far']], ['workshop', 'tower', ['near', 'far']]]);
  // Answers may come back in any order.
  worker.answer(1, { meshes: [mesh('near', 'tower'), mesh('far')] });
  worker.answer(0, { meshes: [mesh('near', 'house')] });
  assert.deepEqual(await first, { archetype: 'house', houseLod: null, near: [{ slot: 'near' }], far: null });
  assert.deepEqual(await second, { archetype: 'tower', houseLod: null, near: [{ slot: 'near' }], far: [{ slot: 'far' }] });
  assert.equal(client.inFlight, 0);
  client.dispose();
});

test('a variant the generator refuses rejects only its own request', async () => {
  const { workers, workerFactory } = fakeLabWorkers();
  const client = new SettlementMeshWorkerClient({ workerFactory });
  const request = client.build({}, 'planter', 0);
  workers[0].answer(0, { error: { code: 'generation_failed', lab: 'workshop', message: 'Width must be between 2 and 16.' } });
  await assert.rejects(request, /Width must be between/);
  assert.equal(client.available, true);
  client.dispose();
});

test('a dead worker is replaced once; after that it stops being offered, and what was owed is still built', () => quietly(async () => {
  const { workers, workerFactory } = fakeLabWorkers();
  const client = new SettlementMeshWorkerClient({ workerFactory });
  const request = client.build({ style: 'granite' }, 'boulder', 1);
  workers[0].emit('error', { message: 'Script error.' });
  assert.equal(workers[0].terminated, true);
  assert.equal(client.available, true);
  assert.equal(workers[1].jobs()[0].input.kind, 'boulder', 'the next one takes over its job');
  workers[1].emit('error', { message: 'Script error.' });
  assert.equal(client.available, false);
  await assert.rejects(client.build({}, 'house', 1), /unavailable/);
  assert.equal((await request).archetype, 'loose-stone');
  assert.equal(client.inFlight, 0);
}));

test('a builder that all labs share outlives the client', async () => {
  const calls = [], builder = { state: { degraded: false }, capacity: 4, build: async (...order) => { calls.push(order); return [mesh('near', 'prop')]; }, dispose: () => assert.fail('not its own') };
  const client = new SettlementMeshWorkerClient({ builder });
  await client.build(FROSTGARD, 'barrel', 2, null, { priority: 31 });
  assert.equal(calls[0][2].priority, 31);
  assert.equal(client.capacity, 4);
  client.dispose();
});

test('without workers the client is simply unavailable', () => {
  const client = new SettlementMeshWorkerClient();
  assert.equal(client.available, typeof Worker !== 'undefined');
  client.dispose();
});
