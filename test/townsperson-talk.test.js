import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { prebuiltAppConfig } from '@mlc-ai/web-llm';
import { NpcSystem } from '../src/editor/actors/NpcSystem.js';
import { ResidentNameplate } from '../src/editor/actors/ResidentNameplate.js';
import { ResidentRoutines } from '../src/editor/locations/residents/ResidentRoutines.js';
import { simulatedPerson } from '../src/editor/people/simulatedPerson.js';
import { hudInteractionBus } from '../src/editor/player/hud/HudInteractionBus.js';
import { TownspersonTalk } from '../src/editor/talk/TownspersonTalk.js';
import { createTalkEngine } from '../src/editor/talk/core/createTalkEngine.js';
import { TALK, TalkSession } from '../src/editor/talk/core/TalkSession.js';
import { TalkStore } from '../src/editor/talk/core/TalkStore.js';
import { OBSTACLE, graphicsObstacle, spaceObstacle } from '../src/editor/talk/core/talkSupport.js';
import { talkMessages } from '../src/editor/talk/core/talkPrompt.js';
import { tidyReply } from '../src/editor/talk/core/tidyReply.js';
import { GameplayOverlayController } from '../src/editor/ui/GameplayOverlayController.js';
import { settle, waitFor } from './helpers/async.js';

const config = yaml.load(readFileSync('config/talk.yaml', 'utf8'));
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
const downloadedStore = () => {
  const store = storeOf({ caches: fakeCaches(config.caches) });
  store.markDownloaded();
  return store;
};

/** An engine whose answers the test gives. */
function fakeEngines({ load = async () => {}, reply = async () => ({ text: 'Good day.', cutOff: false }) } = {}) {
  const made = [];
  const createEngine = () => {
    const engine = { disposed: false, requests: [], load, reply: (request, onText) => { engine.requests.push(request); return reply(request, onText); }, dispose: () => { engine.disposed = true; } };
    made.push(engine);
    return engine;
  };
  return { made, createEngine };
}

const able = { graphics: async () => null, space: async () => null };
function sessionOf({ store = downloadedStore(), engines = fakeEngines(), support = able, settings = config } = {}) {
  const states = [];
  const session = new TalkSession({ person, config: settings, store, support, createEngine: engines.createEngine, onChange: ({ state }) => states.push(state) });
  return { session, states, engines, store };
}

const quietly = async (work) => {
  const { warn } = console;
  console.warn = () => {};
  try { await work(); } finally { console.warn = warn; }
};

test('the model is one the library offers, with the figures the player is told', () => {
  const record = prebuiltAppConfig.model_list.find(({ model_id: id }) => id === config.model.id);
  assert.ok(record, config.model.id);
  assert.equal(Math.round(record.vram_required_MB), config.model.memoryMB);
  for (const feature of record.required_features ?? []) assert.ok(config.model.features.includes(feature));
});

test('the prompt holds what is recorded of the person, the rules and what was said', () => {
  const history = Array.from({ length: 20 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: `said ${index}` }));
  const messages = talkMessages({ person: { ...person, regard: 'grudge', hooks: ['Worried about the road'] }, history, said: 'Who are you?', config });
  const [{ role, content }] = messages;
  assert.equal(role, 'system');
  for (const fact of ['Quavrae Tlauvaneth', '54 years old', 'dark elf', town.name, town.date, 'Kavantryn Tlauvaneth (59)', 'Worried about the road', config.prompt.regard.grudge, ...config.prompt.rules]) {
    assert.ok(content.includes(fact), fact);
  }
  assert.doesNotMatch(content, /undefined|null|\{\w+\}/);
  assert.equal(messages.length, config.conversation.history + 2);
  assert.deepEqual([messages[1].role, messages.at(-1)], ['user', { role: 'user', content: 'Who are you?' }]);
});

test('somebody of whom little is recorded has a whole prompt too', () => {
  const [{ content }] = talkMessages({ person: simulatedPerson({ name: 'Ana', family: 'Vale', hooks: [] }, { date: '1212-01-01' }), history: [], said: 'Hello', config });
  assert.doesNotMatch(content, /undefined|null|\{\w+\}/);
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

test('an answer is without its thinking and ends at a whole sentence', () => {
  assert.equal(tidyReply('<think>\n\n</think>\n\n Good day. '), 'Good day.');
  assert.equal(tidyReply('<think>still at it'), '');
  assert.equal(tidyReply('I mend nets. The sea is', { cutOff: true }), 'I mend nets.');
  assert.equal(tidyReply('I mend “old nets.” And', { cutOff: true }), 'I mend “old nets.”');
  assert.equal(tidyReply('The sea is', { cutOff: true }), 'The sea is…');
});

test('nothing is downloaded before the player agrees, and once here it loads without asking', async () => {
  const store = storeOf(), { session, engines } = sessionOf({ store });
  await session.start();
  assert.equal(session.state, TALK.consent);
  await session.say('Hello');
  assert.equal(engines.made.length, 0);
  await session.agree();
  assert.deepEqual([session.state, engines.made.length], [TALK.ready, 1]);
  for (const name of config.caches) store.caches.kept.add(name);
  const again = sessionOf({ store });
  await again.session.start();
  assert.equal(again.session.state, TALK.ready);
  assert.ok(!again.states.includes(TALK.consent));
  store.caches.kept.clear();
  const cleared = sessionOf({ store });
  await cleared.session.start();
  assert.equal(cleared.session.state, TALK.consent, 'the browser gave the space away, so it asks again');
});

test('a graphics card or browser that cannot is told so, and nothing is loaded', async () => {
  for (const [support, obstacle] of [[{ ...able, graphics: async () => OBSTACLE.graphics }, OBSTACLE.graphics], [{ ...able, space: async () => OBSTACLE.space }, OBSTACLE.space]]) {
    const { session, engines } = sessionOf({ store: storeOf(), support });
    await session.start();
    await session.agree();
    assert.deepEqual([session.state, session.obstacle, engines.made.length], [TALK.unavailable, obstacle, 0]);
  }
  const adapter = (features) => ({ requestAdapter: async () => features && { features: new Set(features) } });
  assert.equal(await graphicsObstacle(config.model, adapter(config.model.features)), null);
  for (const gpu of [undefined, adapter(null), adapter([]), { requestAdapter: async () => { throw new Error('lost'); } }]) assert.equal(await graphicsObstacle(config.model, gpu), OBSTACLE.graphics);
  assert.equal(await spaceObstacle(config.model, { estimate: async () => ({ quota: 1e6, usage: 0 }) }), OBSTACLE.space);
  assert.equal(await spaceObstacle(config.model, { estimate: async () => ({ quota: 1e12, usage: 0 }) }), null);
  assert.equal(await spaceObstacle(config.model, undefined), null);
});

test('a conversation goes back and forth, is kept nowhere and leaves the person as they were', async () => {
  const before = structuredClone(person), store = downloadedStore(), kept = [...store.storage.kept];
  const engines = fakeEngines({ reply: async (request, onText) => { onText('Good'); return { text: 'Good day. I am', cutOff: true }; } });
  const { session, states } = sessionOf({ store, engines });
  await session.start();
  await session.say('  Hello  ');
  await session.say('x'.repeat(1000));
  assert.deepEqual(session.lines.slice(0, 2), [{ role: 'user', content: 'Hello' }, { role: 'assistant', content: 'Good day.' }]);
  assert.equal(session.lines[2].content.length, config.conversation.longest);
  assert.ok(states.includes(TALK.answering));
  assert.deepEqual(engines.made[0].requests[1].messages.slice(1, 3), session.lines.slice(0, 2));
  assert.deepEqual(person, before);
  assert.deepEqual([...store.storage.kept], kept);
});

test('closing frees the model, whatever it is at', async () => {
  const never = () => new Promise(() => {});
  const loading = sessionOf({ engines: fakeEngines({ load: never }) });
  void loading.session.start();
  await waitFor(() => loading.engines.made.length);
  loading.session.close();
  assert.ok(loading.engines.made[0].disposed);

  const answering = sessionOf({ engines: fakeEngines({ reply: never }) });
  await answering.session.start();
  void answering.session.say('Hello');
  const told = answering.states.length;
  answering.session.close();
  assert.ok(answering.engines.made[0].disposed);
  await settle();
  assert.equal(answering.states.length, told, 'a closed conversation says no more');

  const early = sessionOf(), starting = early.session.start();
  early.session.close();
  await starting;
  assert.equal(early.engines.made.length, 0, 'closed before it began to load');
});

test('a model that fails or falls silent is freed', async () => quietly(async () => {
  const broken = sessionOf({ engines: fakeEngines({ load: async () => { throw new Error('device lost'); } }), store: storeOf() });
  await broken.session.start();
  await broken.session.agree();
  assert.deepEqual([broken.session.state, broken.engines.made[0].disposed, broken.store.storage.kept.size], [TALK.failed, true, 0]);

  const silent = sessionOf({ engines: fakeEngines({ reply: () => new Promise(() => {}) }), settings: { ...config, reply: { ...config.reply, stallSeconds: 0.01 } } });
  await silent.session.start();
  void silent.session.say('Hello');
  await waitFor(() => silent.session.state === TALK.failed);
  assert.ok(silent.engines.made[0].disposed);

  const empty = sessionOf({ engines: fakeEngines({ reply: async () => ({ text: '<think>hm', cutOff: true }) }) });
  await empty.session.start();
  await empty.session.say('Hello');
  assert.equal(empty.session.state, TALK.failed);
}));

test('the worker is asked one thing at a time and ended with the engine', async () => {
  const sent = [], worker = { postMessage: (message) => sent.push(message), terminate: () => { worker.ended = true; } };
  const engine = createTalkEngine(worker), progress = [];
  const loaded = engine.load(config.model, (share) => progress.push(share));
  worker.onmessage({ data: { kind: 'part', value: 0.5 } });
  worker.onmessage({ data: { kind: 'done' } });
  await loaded;
  assert.deepEqual([progress, sent], [[0.5], [{ kind: 'load', value: { id: config.model.id } }]]);
  const failing = engine.reply({ messages: [] }, () => {});
  worker.onmessage({ data: { kind: 'failed', value: 'device lost' } });
  await assert.rejects(failing, /device lost/);
  const crashing = engine.reply({ messages: [] }, () => {});
  worker.onerror({ message: '' });
  await assert.rejects(crashing);
  const cut = engine.reply({ messages: [] }, () => {});
  engine.dispose();
  await assert.rejects(cut);
  assert.ok(worker.ended);
});

test('talk is off until it is turned on, and its download can be removed', async () => {
  const store = downloadedStore(), told = [];
  store.subscribe((enabled) => told.push(enabled));
  assert.equal(store.enabled, false);
  store.setEnabled(true);
  assert.deepEqual([store.enabled, told, await store.isDownloaded()], [true, [true], true]);
  await store.removeDownload();
  assert.deepEqual([await store.isDownloaded(), await store.holdsAnything()], [false, false]);
});

/** The talk of the game with its overlays and nameplate, but for the panel and the model. */
async function game({ enabled = true, graphics = async () => null, hostile = null } = {}) {
  const document = { createElement: () => ({ setAttribute() {}, append() {}, replaceChildren() {}, remove() {} }) };
  globalThis.document = document;
  hudInteractionBus.reset();
  const plate = new ResidentNameplate({ parent: null, settings: { nameplateMeters: 4 }, memory: { remember: () => null } });
  delete globalThis.document;
  let prompt = null;
  const stop = hudInteractionBus.subscribe((entry) => { prompt = entry; });
  const player = { blocked: false, setUiBlocked(blocked) { this.blocked = blocked; }, resetInput() {} };
  const overlays = new GameplayOverlayController({ target: new EventTarget(), document: null, getPlayerController: () => player });
  const store = storeOf(), sessions = [], panel = { open() {}, close() {}, show() {}, dispose() {} };
  if (enabled) store.setEnabled(true);
  const talk = new TownspersonTalk({ config, parent: null, overlays, nameplate: plate, store, graphics, createPanel: () => panel,
    createSession: () => { const session = { start: async () => {}, close() { this.closed = true; } }; sessions.push(session); return session; } });
  await settle();
  const entry = { x: 1, z: 0, record: { id: resident.id, person, professionTitle: 'Weaver', hostile } }, here = { x: 0, z: 0 };
  plate.update([entry], here);
  const press = () => talk.handleKey({ code: config.key, preventDefault() {} });
  return { plate, overlays, store, sessions, talk, entry, here, player, press, prompt: () => prompt, end: () => { talk.dispose(); stop(); hudInteractionBus.reset(); } };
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
  assert.deepEqual([prompt().action, prompt().key], ['Talk', config.keyLabel]);
  assert.equal(press(), true);
  assert.deepEqual([sessions.length, player.blocked, prompt()], [1, true, null]);
  assert.equal(press(), false, 'one conversation at a time');
  plate.update([{ x: 0.1, z: 0, record: { id: 'other', person: { ...person } } }, entry], here);
  assert.equal(entry.listening, here);
  overlays.close('talk');
  assert.deepEqual([sessions[0].closed, entry.listening, player.blocked, prompt().action], [true, null, false, 'Talk']);
  end();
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
