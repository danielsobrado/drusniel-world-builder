import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { DEFAULT_CONFIG } from '@drusniel/population-simulator';
import { ResidentMemory } from '../src/editor/actors/ResidentMemory.js';
import { SlainPeople } from '../src/editor/combat/SlainPeople.js';
import { createSimulatorBackend } from '../src/editor/sleep/createSimulatorBackend.js';
import { LocalSimulatorBackend } from '../src/editor/sleep/LocalSimulatorBackend.js';
import { SimulatorSaves } from '../src/editor/sleep/SimulatorSaves.js';
import { WorldSimulatorClient } from '../src/editor/sleep/WorldSimulatorClient.js';
import { connectSimulator } from '../src/labs/simulator.js';
import { SimulatorScenario } from '../src/labs/simulatorScenario.js';
import { memoryIndexedDb } from './fixtures/memory-indexeddb.js';
import { waitFor } from './helpers/async.js';

const { simulator } = yaml.load(readFileSync('config/sleep.yaml', 'utf8')), { id } = simulator.scenario;
// A few towns live as the many do, in a tenth of the time.
const config = { ...simulator, scenario: { ...simulator.scenario, scope: { type: 'pilot' } } };
const { maps } = JSON.parse(readFileSync('maps/manifest.json', 'utf8')), entry = maps.find((map) => map.id === config.map);
const text = readFileSync(`maps/${entry.url}`, 'utf8');
const shelf = (kept = {}) => ({ getItem: (key) => kept[key] ?? null, setItem: (key, value) => { kept[key] = value; } });

/** The game with the real library on a thread that is none; `disk` outlives it, as the browser's storage does. */
function game({ disk = memoryIndexedDb(), slain = null, met = null, settings = config, spoil } = {}) {
  const nights = { begun: 0, ended: 0 }, saves = new SimulatorSaves({ factory: disk.factory });
  const connect = () => {
    const scenario = new SimulatorScenario({ saves, readMap: async () => ({ name: entry.name, text }) });
    nights.begun += 1;
    return { ask: async (method, argument) => { spoil?.(method); return structuredClone(await scenario[method](argument)); }, dispose: () => { nights.ended += 1; } };
  };
  const backend = new LocalSimulatorBackend({ config: settings, maps: 'http://game/maps/manifest.json', saves, connect });
  return { disk, nights, saves, client: new WorldSimulatorClient({ config: settings, backend, slain, met }) };
}
/** Once the night is kept, or has failed to be. */
const until = (condition) => waitFor(condition, { timeoutMs: 20000, intervalMs: 5 });
const everybody = ({ files }) => Object.values(files).flatMap(({ residents, outlaws }) => [...residents, ...outlaws ?? []]);

test('a night moves the towns on, and the next visit goes on from there', async () => {
  const slain = new SlainPeople(shelf()), met = new ResidentMemory(shelf()), first = game({ slain, met });
  assert.equal(await first.client.current(), null, 'nobody has slept yet');
  const evening = await first.client.advance(1);
  assert.equal(evening.date.day, 1);
  assert.ok(evening.people.index.settlements.length > 1);
  const outlaw = everybody(evening.people).find(({ role }) => role === 'outlaw').id, neighbour = everybody(evening.people).find(({ role }) => role === 'worker').id;
  slain.add(outlaw);
  met.remember(neighbour);
  const morning = await first.client.advance(25);
  assert.equal(morning.date.day, 26);
  assert.ok(morning.news.length <= config.news);
  assert.ok(!everybody(morning.people).some((person) => person.id === outlaw), 'the slain stay dead');

  const again = game({ disk: first.disk, slain, met });
  const next = await first.client.advance(1);
  assert.equal(next.date.day, 27);
  assert.deepEqual([slain.untold, met.untold], [[], []], 'told once the night is kept');
  assert.equal((await again.client.current()).index.day, 26, 'as last kept');

  // The same days with a visit in between, and without.
  const apart = game(), whole = game();
  await apart.client.advance(12);
  await until(() => apart.nights.ended === 1);
  const rejoined = await game({ disk: apart.disk }).client.advance(18);
  assert.equal(rejoined.people.index.stateChecksum, (await whole.client.advance(30)).people.index.stateChecksum);
});


test('a night that cannot be written leaves the one before it, and is told again', async () => {
  const slain = new SlainPeople(shelf()), { client, disk, nights, saves } = game({ slain });
  const { people } = await client.advance(1);
  await until(() => nights.ended === 1);
  slain.add(everybody(people).find(({ role }) => role === 'outlaw').id);
  disk.faults.write = true;
  await client.advance(1);
  await until(() => nights.ended === 2);
  assert.equal(slain.untold.length, 1);
  await assert.rejects(saves.keep(id, { save: {}, people: {}, about: {} }), /disk is full/);
  disk.faults.write = false;
  assert.equal((await saves.people(id)).index.day, 1);
  assert.equal((await client.advance(3)).date.day, 4);
});

test('a save that cannot be read gives way to the one before it, and then to a new beginning', async () => {
  const { client, disk, nights } = game();
  await client.advance(2);
  await client.advance(2);
  await until(() => nights.ended === 2);
  const spoil = async (key) => { const zipped = new Response(new Blob(['{}']).stream().pipeThrough(new CompressionStream('gzip'))); disk.stored.get(key).bytes = new Uint8Array(await zipped.arrayBuffer()); };
  const slain = new SlainPeople(shelf());
  slain.add('told on the lost night');
  slain.tell(slain.all);
  disk.stored.get(id).bytes = new Uint8Array(3);
  const older = game({ disk, slain }), { tell } = older.client.backend, heard = [];
  older.client.backend.tell = function hear(told, signal) { heard.push(told.slain); return tell.call(this, told, signal); };
  assert.equal((await older.client.advance(1)).date.day, 3);
  assert.deepEqual(heard, [['told on the lost night']], 'the older one is told again');
  await until(() => older.nights.ended === 1);
  for (const key of [id, `${id}:previous`]) await spoil(key);
  assert.equal((await game({ disk }).client.advance(1)).date.day, 1);
});

test('one wakes to the days that passed when time is up, and without a simulator when it fails', async () => {
  const hurried = { ...config, timeoutMs: 400 }, asked = [];
  const connect = () => ({ ask: async (method) => {
    asked.push(method);
    if (method !== 'step') return method === 'open' ? 'found' : method === 'tell' ? { slain: true, met: true } : { index: {}, files: {} };
    await new Promise((resolve) => { setTimeout(resolve, 250); });
    return { date: { day: asked.filter((name) => name === 'step').length * config.sliceDays }, events: [] };
  }, dispose() {} });
  const slow = new WorldSimulatorClient({ config: hurried, backend: new LocalSimulatorBackend({ config: hurried, maps: '', saves: null, connect }) });
  assert.equal((await slow.advance(60)).date.day, 2 * config.sliceDays);
  const broken = game({ spoil: (method) => { if (method === 'step') throw new Error('broken'); } });
  assert.equal(await broken.client.advance(1), null);
  assert.deepEqual(broken.nights, { begun: 1, ended: 1 });
});

test('a thread or a disk that never answers holds nobody asleep', async (t) => {
  // Node does not wait for the timers of `AbortSignal.timeout`.
  const awake = setInterval(() => {}, 1000);
  t.after(() => clearInterval(awake));
  const hurried = { ...config, timeoutMs: 60 }, never = new Promise(() => {}), date = { day: 1 };
  for (const mute of ['open', 'step', 'people', 'keep']) {
    let ended = 0;
    const connect = () => ({ ask: (method) => (method === mute ? never : Promise.resolve({ open: 'found', tell: { slain: true, met: true }, step: { date, events: [] }, people: { index: {}, files: {} } }[method])), dispose: () => { ended += 1; } });
    const client = new WorldSimulatorClient({ config: hurried, backend: new LocalSimulatorBackend({ config: hurried, maps: '', saves: { people: () => never }, connect }) });
    assert.equal(Boolean(await client.advance(1)), mute === 'keep', mute);
    await until(() => ended === 1);
    assert.equal(await client.current(), null);
    if (mute === 'keep') assert.ok(await client.advance(1), 'the next night begins all the same');
  }
});

test('the thread answers each question, passes on faults and can be ended', async () => {
  const worker = { postMessage: ({ id: number, method }) => queueMicrotask(() => worker.onmessage({ data: method === 'open' ? { id: number, result: 'found' } : { id: number, error: 'no map' } })), terminate() { this.ended = true; } };
  const { ask, dispose } = connectSimulator({ workerFactory: () => worker });
  assert.equal(await ask('open'), 'found');
  await assert.rejects(ask('step', 1), { code: 'generation_failed', message: 'no map' });
  worker.postMessage = () => {};
  const waiting = ask('people');
  dispose();
  await assert.rejects(waiting, { code: 'disposed' });
  assert.ok(worker.ended);
});

test('only a known backend is taken', () => {
  assert.throws(() => createSimulatorBackend({ ...config, backend: 'cloud' }, { maps: '' }), /simulator.backend/);
});

test('the library knows the peoples of this map as they are here', () => {
  // After a change here: `npm run import:ilondar` in the library, and its new commit in package.json.
  const { peoples: { regions } } = DEFAULT_CONFIG.rules, { regions: here } = yaml.load(readFileSync('config/region-peoples.yaml', 'utf8'));
  const percent = (races) => Object.fromEntries(Object.entries(races).map(([race, share]) => [race, Math.round(share * 1e4) / 100]));
  for (const [name, { setting, towns = {} }] of Object.entries(here)) {
    const there = regions.towns[name] ?? {};
    assert.equal(regions.settings[name], setting, name);
    assert.deepEqual(Object.fromEntries(Object.entries(there).map(([people, races]) => [people, percent(races)])), towns, name);
  }
});
