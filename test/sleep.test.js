import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { WORLD_SIM_SCHEMA, WorldSimRoster } from '../src/editor/actors/WorldSimRoster.js';
import { ResidentMemory } from '../src/editor/actors/ResidentMemory.js';
import { SlainPeople } from '../src/editor/combat/SlainPeople.js';
import { PlayerVitals } from '../src/editor/player/PlayerVitals.js';
import { Sleep, hoursAsleep } from '../src/editor/sleep/Sleep.js';
import { HttpSimulatorBackend } from '../src/editor/sleep/HttpSimulatorBackend.js';
import { WorldSimulatorClient } from '../src/editor/sleep/WorldSimulatorClient.js';
import { DayNightCycle } from '../src/editor/stylized/sky/dayNightCycle.js';
import { settle } from './helpers/async.js';

const config = yaml.load(readFileSync('config/sleep.yaml', 'utf8')), { scenario: { id } } = config.simulator;
const header = (day) => ({ schema: WORLD_SIM_SCHEMA, version: 1, date: `day ${day}`, day, stateChecksum: `c${day}` });

/** A simulator of one town that answers as the real one does, and counts its days. */
function simulator({ exists = false, down = false, camps = true, meetings = true, slain = null, met = null } = {}) {
  const asked = [], state = { day: exists ? 4 : null, down, slain: [], met: [], evidence: [] };
  const reply = (status, data) => ({ ok: status < 300, status, json: async () => ({ data }) });
  const request = async (url, { method = 'GET', body } = {}) => {
    if (state.down) throw new TypeError('fetch failed');
    const path = url.slice(config.simulator.path.length);
    asked.push(`${method} ${path}`);
    if (method === 'POST' && path === '/scenarios') { state.day = 0; return reply(201, { id: JSON.parse(body).name.toLowerCase().replace(' ', '-') }); }
    if (state.day === null) return reply(404);
    if (path === `/scenarios/${id}`) return reply(200, {});
    if (path.endsWith('/outlaws')) { if (!camps) return reply(404); const told = JSON.parse(body); state.slain.push(...told.slain); state.evidence.push(...told.evidence); return reply(200, {}); }
    if (path.endsWith('/meetings')) { if (!meetings) return reply(404); state.met.push(...JSON.parse(body).people); return reply(200, {}); }
    if (path.endsWith('/step')) { state.day += JSON.parse(body).days; return reply(200, { date: { day: state.day, year: 1212, month: 1, dayOfMonth: state.day + 1 } }); }
    if (path.includes('/events')) return reply(200, [{ day: state.day, message: 'Stepped', data: {} }, { day: state.day, kind: 'promoted', message: 'Vale: Came into focus', data: { eventId: 'event:2' } }, { day: state.day, message: 'Vale: Retired', data: { eventId: 'event:1' } }, { day: state.day - 50, message: 'Long ago', data: { eventId: 'event:0' } }]);
    return reply(200, { index: { ...header(state.day), settlements: [{ sourceId: 60, file: 'settlements/60.json' }] }, files: { 'settlements/60.json': { ...header(state.day), sourceId: 60, population: 10, residents: [] } } });
  };
  return { client: new WorldSimulatorClient({ config: config.simulator, backend: new HttpSimulatorBackend({ config: config.simulator, request }), slain, met }), asked, state };
}

function sleeper({ client, refusal = () => null, hour = 22, paused = false } = {}) {
  const cycle = new DayNightCycle({ hour, paused }), vitals = new PlayerVitals(), seen = { notices: [], people: [], eyes: [] };
  vitals.applyDamage(0.5);
  const sleep = new Sleep({ config, cycle, vitals, simulator: client ?? null, refusal, pause: async () => {}, onPeople: (people) => seen.people.push(people), notify: (notice) => seen.notices.push(notice),
    eyes: { close: async () => seen.eyes.push('shut'), open: async () => seen.eyes.push('open') } });
  return { sleep, cycle, vitals, seen };
}

test('one sleeps through the night, and by day takes a nap', () => {
  assert.equal(hoursAsleep(22, config), 9);
  assert.equal(hoursAsleep(2, config), 5);
  assert.equal(hoursAsleep(12, config), config.nap);
  assert.equal(hoursAsleep(6.5, config), config.nap, 'not for half an hour');
});

test('the first night makes the game a scenario of its own, and no other is touched', async () => {
  const { client, asked } = simulator(), { sleep, cycle, vitals, seen } = sleeper({ client });
  assert.equal(await sleep.begin(), true);
  assert.deepEqual(asked.slice(0, 4), [`GET /scenarios/${id}`, 'POST /scenarios', `POST /scenarios/${id}/outlaws`, `POST /scenarios/${id}/step`]);
  assert.ok(asked.every((line) => line === 'POST /scenarios' || `${line}/`.includes(`/${id}/`)));
  assert.equal(cycle.hour, 7);
  assert.ok(Math.abs(cycle.dayCount - 9 / 24) < 1e-9);
  assert.equal(vitals.levels.life, 1);
  assert.deepEqual(seen.eyes, ['shut', 'open']);
  assert.equal(seen.people[0].index.day, 1);
  assert.match(seen.notices[0].eyebrow, /07:00/);
  assert.equal(seen.notices[0].subtitle, 'Vale: Retired', 'only news of these days, and of people');
});

const shelf = (kept = {}) => ({ getItem: (key) => kept[key] ?? null, setItem: (key, value) => { kept[key] = value; } });

test('the simulator is told once of whom the player has slain, and again if it begins anew', async () => {
  const storage = shelf(), slain = new SlainPeople(storage);
  slain.add('npc:60:7');
  const first = simulator({ exists: true, slain });
  await sleeper({ client: first.client }).sleep.begin();
  slain.add('npc:60:8', { witnesses: ['npc:60:9'], trace: 0.4 });
  await sleeper({ client: first.client }).sleep.begin();
  assert.deepEqual(first.state.slain, ['npc:60:7', 'npc:60:8']);
  assert.ok(first.asked.indexOf(`POST /scenarios/${id}/outlaws`) < first.asked.indexOf(`POST /scenarios/${id}/step`), 'before the days go by');

  const reloaded = new SlainPeople(storage);
  assert.ok(reloaded.has('npc:60:7') && reloaded.untold.length === 0);
  const anew = simulator({ slain: reloaded });
  await sleeper({ client: anew.client }).sleep.begin();
  assert.deepEqual(anew.state.slain, ['npc:60:7', 'npc:60:8']);
  assert.deepEqual(anew.state.evidence, [{ person: 'npc:60:7', witnesses: [], trace: 0 }, { person: 'npc:60:8', witnesses: ['npc:60:9'], trace: 0.4 }]);
  const older = new SlainPeople(shelf({ 'drusniel.worldSim.slain.v1': '{"npc:60:1":true,"npc:60:2":false}' }));
  assert.deepEqual([older.untold, older.evidence(['npc:60:2'])], [['npc:60:2'], [{ person: 'npc:60:2', witnesses: [], trace: 0 }]], 'as kept before there was evidence');
  assert.deepEqual(reloaded.untold, []);
});

test('whom the simulator could not be told of is kept for another night', async () => {
  for (const how of [{ down: true }, { exists: true, camps: false }]) {
    const slain = new SlainPeople(shelf());
    slain.add('npc:60:7');
    const { client, state, asked } = simulator({ ...how, slain });
    await sleeper({ client }).sleep.begin();
    assert.deepEqual(slain.untold, ['npc:60:7']);
    if (how.exists) assert.ok(state.day === 5 && !asked.includes('POST /scenarios'), 'one from before the camps lives on as it did');
  }
});

test('the simulator is told once of whom the player has met, and again if it begins anew', async () => {
  const storage = shelf(), met = new ResidentMemory(storage), first = simulator({ exists: true, met });
  met.remember('npc:60:2');
  await sleeper({ client: first.client }).sleep.begin();
  met.remember('npc:60:2');
  met.remember('npc:60:3');
  await sleeper({ client: first.client }).sleep.begin();
  await sleeper({ client: first.client }).sleep.begin();
  assert.deepEqual(first.state.met, ['npc:60:2', 'npc:60:3']);
  assert.ok(first.asked.indexOf(`POST /scenarios/${id}/meetings`) < first.asked.indexOf(`POST /scenarios/${id}/step`), 'before the days go by');
  const reloaded = new ResidentMemory(storage), anew = simulator({ met: reloaded });
  assert.equal(reloaded.untold.length, 0);
  await sleeper({ client: anew.client }).sleep.begin();
  assert.deepEqual(anew.state.met, ['npc:60:2', 'npc:60:3']);
});

test('a simulator that knows nothing of meetings lives on, and is told another night', async () => {
  const met = new ResidentMemory(shelf()), { client, state } = simulator({ exists: true, meetings: false, met });
  met.remember('npc:60:2');
  await sleeper({ client }).sleep.begin();
  assert.deepEqual([state.day, met.untold], [5, ['npc:60:2']]);
});

test('a night makes up for the days one was up, to a limit', async () => {
  const { client, state } = simulator({ exists: true }), { sleep, cycle } = sleeper({ client });
  cycle.update(cycle.dayLengthSeconds * 5);
  await sleep.begin();
  assert.equal(state.day, 4 + 5);
  await sleep.begin();
  assert.equal(state.day, 4 + 6, 'the next night is one day again');
  cycle.update(cycle.dayLengthSeconds * 500);
  await sleep.begin();
  assert.equal(state.day, 4 + 6 + config.simulator.mostDays);
});

test('without a simulator one sleeps all the same, and is told', async () => {
  for (const away of [simulator({ down: true }).client, null]) {
    const { sleep, cycle, vitals, seen } = sleeper({ client: away });
    assert.equal(await sleep.begin(), true);
    assert.ok(cycle.hour === 7 && vitals.levels.life === 1 && seen.people.length === 0);
    assert.equal(/not running/.test(seen.notices[0].subtitle), away !== null);
  }
});

test('one does not sleep where one may not, nor twice at once; a sky held by hand stays', async () => {
  const { client, asked } = simulator(), awake = sleeper({ client, refusal: () => 'Enemies near' });
  assert.equal(await awake.sleep.begin(), false);
  assert.deepEqual([asked.length, awake.seen.eyes.length, awake.seen.notices[0].title], [0, 0, 'Enemies near']);
  const { sleep, cycle } = sleeper({ client, hour: 12, paused: true });
  assert.deepEqual(await Promise.all([sleep.begin(), sleep.begin()]), [true, false]);
  assert.equal(cycle.hour, 12);
});

test('the eyes open again even if something fails', async () => {
  const { sleep, seen } = sleeper({ client: { advance: async () => { throw new Error('broken'); } } });
  await assert.rejects(sleep.begin(), /broken/);
  assert.deepEqual([seen.eyes, sleep.asleep], [['shut', 'open'], false]);
});

const turn = settle;
const disk = { 'index.json': { ...header(0), settlements: [{ sourceId: 60, file: 'settlements/60.json' }] }, 'settlements/60.json': { ...header(0), sourceId: 60 } };
const roster = (live) => new WorldSimRoster({ baseUrl: '/', settings: { enabled: true, path: 'world-sim' }, live, load: async (url) => disk[url.replace('/world-sim/', '')] ?? null });

test('towns show the people of the running simulator, and after sleep those of the morning', async () => {
  const { client } = simulator({ exists: true }), people = roster(client);
  people.settlement(60);
  for (let wait = 0; wait < 5; wait += 1) await turn();
  assert.equal(people.settlement(60).day, 4);
  const { revision } = people;
  people.adopt((await client.advance(2)).people);
  assert.equal(people.settlement(60).day, 6);
  assert.equal(people.settlement(18), null);
  assert.ok(people.revision > revision);
  people.retain(new Set());
  assert.equal(people.settlement(60).day, 6, 'come back to');
});

test('with no simulator, or no night slept yet, the export on disk is used', async () => {
  for (const { client } of [simulator({ down: true }), simulator()]) {
    const people = roster(client);
    people.settlement(60);
    for (let wait = 0; wait < 5; wait += 1) await turn();
    people.settlement(60);
    await turn();
    assert.equal(people.settlement(60).day, 0);
  }
});
