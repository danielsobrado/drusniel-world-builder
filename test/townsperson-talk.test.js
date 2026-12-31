import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { sep } from 'node:path';
import test from 'node:test';
import yaml from 'js-yaml';
import { prebuiltAppConfig } from '@mlc-ai/web-llm';
import { OBSTACLE, TALK, TALK_CONFIG as config, TalkSession, TalkStore, talkMessages } from '@drusniel/population-simulator/talk';
import { NpcSystem } from '../src/editor/actors/NpcSystem.js';
import { ResidentNameplate } from '../src/editor/actors/ResidentNameplate.js';
import { ResidentRoutines } from '../src/editor/locations/residents/ResidentRoutines.js';
import { simulatedPerson } from '../src/editor/people/simulatedPerson.js';
import { hudInteractionBus } from '../src/editor/player/hud/HudInteractionBus.js';
import { TownspersonTalk } from '../src/editor/talk/TownspersonTalk.js';
import { GameplayOverlayController } from '../src/editor/ui/GameplayOverlayController.js';
import { settle } from './helpers/async.js';

const controls = yaml.load(readFileSync('config/talk.yaml', 'utf8'));
const town = JSON.parse(readFileSync('public/world-sim/settlements/100.json', 'utf8'));
const resident = town.residents.find(({ name, family }) => name === 'Quavrae' && family === 'Tlauvaneth');
const person = simulatedPerson(resident, town);

function fakeStorage() {
  const kept = new Map();
  return { kept, getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key) };
}

function fakeCaches(names = []) {
  const kept = new Set(names);
  return { kept, has: async (name) => kept.has(name), delete: async (name) => kept.delete(name) };
}

const storeOf = ({ storage = fakeStorage(), caches = fakeCaches() } = {}) => new TalkStore({ config, storage, caches, target: new EventTarget() });

test('the game and the library agree on the model, and on where a player’s choice and download are kept', () => {
  const record = prebuiltAppConfig.model_list.find(({ model_id: id }) => id === config.model.id);
  assert.ok(record, config.model.id);
  assert.equal(Math.round(record.vram_required_MB), config.model.memoryMB);
  assert.deepEqual(config.storage, { enabled: 'drusniel.talk.enabled.v1', downloaded: 'drusniel.talk.model.v1' });
});

test('only the worker brings the library that runs the model', () => {
  const folder = 'node_modules/@drusniel/population-simulator/package-dist', names = (file) => readFileSync(file, 'utf8').includes('@mlc-ai/web-llm');
  assert.deepEqual(globSync(`${folder}/*.js`).filter(names), [`${folder}/talk-worker.js`].map((file) => file.replaceAll('/', sep)));
  const reaches = globSync('src/**/*.js').filter((file) => /web-llm|talk-worker/.test(readFileSync(file, 'utf8')));
  assert.deepEqual(reaches.map((file) => file.split(sep).join('/')), ['src/labs/talk.worker.js']);
});

test('the prompt holds what the game knows of the person', () => {
  const [{ content }] = talkMessages({ person: { ...person, regard: 'grudge', hooks: ['Worried about the road'] }, history: [], said: 'Who are you?', config });
  for (const fact of ['Quavrae Tlauvaneth', '54 years old', 'dark elf', town.name, town.date, 'Kavantryn Tlauvaneth (59)', 'Worried about the road', config.prompt.regard.grudge]) {
    assert.ok(content.includes(fact), fact);
  }
  const [{ content: little }] = talkMessages({ person: simulatedPerson({ name: 'Ana', family: 'Vale', hooks: [] }, { date: '1212-01-01' }), history: [], said: 'Hello', config });
  for (const text of [content, little]) assert.doesNotMatch(text, /undefined|null|\{\w+\}/);
});

test('what a person keeps secret never reaches the model', () => {
  const secret = 'began to plan how to burn the granary', plot = { id: 'plot:1', aim: secret, members: [{ personId: resident.id, role: 'leader' }] };
  const secrets = { plots: [plot], plot, knowledge: [{ event: secret, wouldTell: false }], milestones: [{ kind: 'plot-hatched', summary: secret }], events: [secret], outlook: { fears: [secret] } };
  const plotter = { ...resident, ...secrets, identity: { ...resident.identity, ...secrets } };
  const plotted = { ...town, ...secrets, residents: town.residents.map((other) => ({ ...other, ...secrets })) };
  for (const told of [simulatedPerson(plotter, plotted), { ...simulatedPerson(plotter, plotted), ...secrets }]) {
    assert.deepEqual(talkMessages({ person: told, history: [], said: 'Any plans?', config }), talkMessages({ person, history: [], said: 'Any plans?', config }));
  }
});

/** The talk of the game with its overlays and nameplate, but for the panel and the model. */
async function game({ enabled = true, graphics = async () => null, hostile = null, createEngine = () => assert.fail('no model is started'), createSession } = {}) {
  const document = { createElement: () => ({ setAttribute() {}, append() {}, replaceChildren() {}, remove() {} }) };
  globalThis.document = document;
  hudInteractionBus.reset();
  const plate = new ResidentNameplate({ parent: null, settings: { nameplateMeters: 4 }, memory: { remember: () => null } });
  delete globalThis.document;
  let prompt = null;
  const stop = hudInteractionBus.subscribe((entry) => { prompt = entry; });
  const player = { blocked: false, setUiBlocked(blocked) { this.blocked = blocked; }, resetInput() {} };
  const overlays = new GameplayOverlayController({ target: new EventTarget(), document: null, getPlayerController: () => player });
  const store = storeOf(), sessions = [], panel = { open() {}, close() {}, show(session) { this.session = session; }, dispose() {} };
  if (enabled) store.setEnabled(true);
  const talk = new TownspersonTalk({ controls, config, parent: null, overlays, nameplate: plate, store, graphics, createPanel: () => panel, createEngine,
    createSession: createSession ?? (() => { const session = { start: async () => {}, close() { this.closed = true; } }; sessions.push(session); return session; }) });
  await settle();
  const entry = { x: 1, z: 0, record: { id: resident.id, person, professionTitle: 'Weaver', hostile } }, here = { x: 0, z: 0 };
  plate.update([entry], here);
  const press = () => talk.handleKey({ code: controls.key, preventDefault() {} });
  return { plate, panel, overlays, store, sessions, talk, entry, here, player, press, prompt: () => prompt, end: () => { talk.dispose(); stop(); hudInteractionBus.reset(); } };
}

test('with the setting off the nameplate is as it was and the key is nobody’s', async () => {
  const { prompt, press, sessions, end } = await game({ enabled: false });
  assert.deepEqual([prompt().target, prompt().action, prompt().footnote], [person.name, '', 'First meeting']);
  assert.equal(press(), false);
  assert.equal(sessions.length, 0);
  end();
});

test('a computer that cannot says so on the nameplate and offers nothing', async () => {
  const { prompt, press, end } = await game({ graphics: async () => OBSTACLE.graphics });
  assert.deepEqual([prompt().action, prompt().footnote], ['', 'First meeting · Talk isn’t available here']);
  assert.equal(press(), false);
  end();
});

test('the person listens while one talks, the player stands still, and closing ends it', async () => {
  const { plate, overlays, sessions, entry, here, player, press, prompt, end } = await game();
  assert.deepEqual([prompt().action, prompt().key], ['Talk', controls.keyLabel]);
  assert.equal(press(), true);
  assert.deepEqual([sessions.length, player.blocked, prompt()], [1, true, null]);
  assert.equal(press(), false, 'one conversation at a time');
  plate.update([{ x: 0.1, z: 0, record: { id: 'other', person: { ...person } } }, entry], here);
  assert.equal(entry.listening, here);
  overlays.close('talk');
  assert.deepEqual([sessions[0].closed, entry.listening, player.blocked, prompt().action], [true, null, false, 'Talk']);
  end();
});

test('no model starts before the player agrees; a talk leaves the person and the store as they were, and closing frees it', async () => {
  const engines = [], before = structuredClone(person);
  const createEngine = () => {
    const engine = { load: async () => {}, reply: async () => ({ text: 'Good day.', cutOff: false }), dispose() { this.freed = true; } };
    engines.push(engine);
    return engine;
  };
  const world = await game({ createEngine, createSession: (options) => new TalkSession({ ...options, support: { graphics: async () => null, space: async () => null } }) });
  world.press();
  await settle();
  const { session } = world.panel, kept = () => Object.fromEntries(world.store.storage.kept);
  assert.deepEqual([session.state, engines.length], [TALK.consent, 0]);
  await session.agree();
  const ready = kept();
  await session.say('Hello');
  assert.deepEqual([session.state, session.lines.at(-1).content], [TALK.ready, 'Good day.']);
  assert.deepEqual([person, kept()], [before, ready]);
  world.overlays.close('talk');
  assert.ok(engines[0].freed);
  world.end();
});

test('leaving, sleeping, turning it off and disposing each end the conversation', async () => {
  for (const leave of [
    ({ plate, here }) => plate.update([], here),
    ({ plate, entry }) => plate.update([entry], { x: 100, z: 0 }),
    ({ plate }) => plate.update([], null),
    ({ overlays }) => { overlays.registerOverlay('sleep', {}); overlays.open('sleep'); },
    ({ store }) => store.setEnabled(false),
    ({ talk }) => talk.dispose(),
  ]) {
    const world = await game();
    world.press();
    leave(world);
    assert.ok(world.sessions[0].closed, String(leave));
    assert.ok(!world.overlays.isOpen('talk'));
    world.end();
  }
});

test('whoever means harm is not spoken to, and a door nearer at hand keeps its key', async () => {
  const foe = await game({ hostile: {} });
  assert.deepEqual([foe.prompt().action, foe.press()], ['', false]);
  foe.end();
  const { press, end } = await game();
  hudInteractionBus.publish('door', { kind: 'door', target: 'Door', action: 'Open' });
  assert.equal(press(), false);
  end();
});

test('who listens stands still and turns to the player, in the streets and below ground', () => {
  const listening = { x: 10, z: 0 };
  const walker = { record: { id: 'a' }, listening, x: 0, z: 0, target: { x: 0, z: 50 }, wait: 1, speed: 2, actions: {}, meshes: [], definition: { clips: {} },
    root: { rotation: { y: 0 }, position: {} }, walker: {}, crowd: { move() {} } };
  const system = Object.assign(Object.create(NpcSystem.prototype), { entries: new Map([['a', walker]]), animationFrame: 0, place() {} });
  for (let frame = 0; frame < 60; frame += 1) system.update(0.1, null);
  assert.deepEqual([walker.x, walker.z], [0, 0]);
  assert.ok(Math.abs(walker.root.rotation.y - Math.PI / 2) < 0.01);

  const walks = { points: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 20 }], narrow: new Set(), towards: () => [1, -1], nav: { standAt: () => 0 } };
  const record = { seed: 7, home: 0, haunts: [1], work: null, hours: null };
  const routines = new ResidentRoutines({ walks, people: [record], hour: 12 }), [someone] = routines.people;
  Object.assign(someone, { here: 0, next: 1, goal: 1, along: 5, stride: 1, shown: 1 });
  routines.update(0.1, 12);
  const { x, z } = someone;
  someone.listening = { x: x + 10, z };
  for (let frame = 0; frame < 60; frame += 1) routines.update(0.1, 12);
  assert.deepEqual([someone.x, someone.z], [x, z]);
  assert.ok(Math.sin(someone.yaw) > 0.999 && someone.stride < 0.01);
  someone.listening = null;
  routines.update(0.1, 12);
  assert.ok(someone.z > z, 'and goes on their way after');
});
