import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import * as library from '@drusniel/procedural-npc';
import { TownActivities, createNpcCrowd } from '@drusniel/procedural-npc/three';
import { castTown } from '../src/editor/actors/townCast.js';
import { NpcSystem } from '../src/editor/actors/NpcSystem.js';
import { residentManifest } from '../src/editor/actors/ResidentManifest.js';
import { resolveExplorationConfig } from '../src/editor/exploration/ExplorationConfig.js';
import { MadePeople } from '../src/editor/people/made/MadePeople.js';
import { MADE, planTownBodies } from '../src/editor/people/made/planTownBodies.js';
import { createBuilder } from '../src/labs/npcs.js';
import { settle } from './helpers/async.js';
import { buildShader } from './helpers/buildShader.js';
import { parts, wardrobe } from './helpers/people.js';

const settings = { towns: ['Town'], bodies: 12, simplerMeters: 13, pictureMeters: 45 };
const town = (loreRealm, extra = {}) => residentManifest({ id: 7, name: 'Town', population: 14000, cellX: 1, cellZ: 1, loreRealm }, { tileSize: 4, worldSeed: 3, settings: { maxPerSettlement: 36, wanderRadius: 18 }, wardrobe, standInsOnly: true, ...extra });
const plan = (records, culture, bodies = 12) => planTownBodies(records, { key: '7:a', culture, bodies, wardrobe, library });

test('the town uses the configured head revision for both bodies and palettes', () => {
  assert.throws(() => resolveExplorationConfig({ libraryPeople: { anatomy: 'orc' } }));
  const { anatomy } = resolveExplorationConfig({ libraryPeople: { anatomy: ['orc', 'goblin'] } }).libraryPeople;
  const records = ['orc', 'goblin', 'human'].map((race, id) => ({ id, race, trade: 'neighbour', seed: 1 }));
  const cast = planTownBodies(records, { key: 'a', culture: library.CULTURE_IDS[0], bodies: 3, wardrobe, library, anatomy });
  for (const { race, made: { body, colours, plan } } of cast) {
    const expected = race === 'human' ? 2 : 3;
    assert.equal(plan.bodies[body].revision, expected);
    assert.equal(plan.people[colours].revision, expected);
  }
});

test('a town keeps within its bodies, and people keep race, sex and trade as far as those go', () => {
  for (const realm of library.CULTURE_IDS) for (const most of [1, 5, 12]) {
    const records = town(realm), cast = plan(records, realm, most), made = cast.filter((record) => record.made);
    assert.deepEqual(cast.map(({ id, x, z }) => [id, x, z]), records.map(({ id, x, z }) => [id, x, z]));
    const { bodies, people } = made[0].made.plan;
    assert.ok(people.every(recipe => recipe.revision === 2));
    assert.ok(bodies.length <= most, `${realm}: ${bodies.length} bodies`);
    assert.equal(new Set(made.map((record) => record.made.colours)).size, people.length);
    for (const { made: { body, colours }, race } of made) {
      assert.equal(bodies[body].race, race);
      assert.equal(bodies[body].sexPresentation, people[colours].sexPresentation);
    }
    for (const record of cast) if (!record.made) assert.ok(record.kind.startsWith('stand-in:'), record.kind);
    for (const recipe of people) assert.ok(library.resolveNpc(library.normalizeNpcRecipe(recipe)).body.height > 0.8);
  }
});

test('the simulator says who is a woman, and whoever can be fought stays a stand-in', () => {
  const records = [
    { id: 'a', kind: 'stand-in:human:neighbour', race: 'human', trade: 'neighbour', seed: 1, person: { sex: 'female' } },
    { id: 'b', kind: 'stand-in:human:neighbour', race: 'human', trade: 'neighbour', seed: 1, person: { sex: 'male' } },
    { id: 'c', kind: 'stand-in:human:neighbour', race: 'human', trade: 'neighbour', seed: 1, hostile: {} },
    { id: 'd', kind: 'stand-in:giant:neighbour', race: 'giant', trade: 'neighbour', seed: 1 },
    { id: 'e', kind: 'paladin', seed: 1 },
  ];
  const cast = plan(records, 'lumeshire');
  assert.deepEqual(cast.map(({ kind }) => kind.startsWith(MADE)), [true, true, false, false, false]);
  assert.deepEqual(cast.slice(0, 2).map(({ made: { plan: { people }, colours } }) => people[colours].sexPresentation), [1, 0]);
});

test('the settings are checked, and the trial is off', () => {
  assert.equal(resolveExplorationConfig().libraryPeople.enabled, false);
  assert.throws(() => resolveExplorationConfig({ libraryPeople: { towns: 'Town' } }));
  assert.throws(() => resolveExplorationConfig({ libraryPeople: { pictureMeters: 5 } }));
});

/** The library with bodies built here, for there are no workers in Node. */
const open = async () => ({
  ...library, TownActivities, createNpcCrowd,
  createBuilder: () => ({
    look: async (recipe) => {
      const dna = library.resolveNpc(library.normalizeNpcRecipe(recipe));
      return { dna, middle: library.buildMesh(dna, 'far'), far: library.buildMesh(dna, 'far'), motion: library.bakeMotion(dna) };
    },
    dispose() {},
  }),
});
const quiet = async (work) => { const { warn } = console; console.warn = () => {}; try { return await work(); } finally { console.warn = warn; } };

test('the town system walks people of the library, lets them go and has them back', () => quiet(async () => {
  const installed = [], made = new MadePeople({ settings: { ...settings, bodies: 2 }, wardrobe, renderer: null, onInstalled: (root) => installed.push(root), open });
  assert.equal(made.ready(), false);
  await new Promise((resolve) => { setTimeout(resolve); });
  assert.equal(made.ready(), true);
  const terrainView = { getCanonicalHeight: () => 2, floatingOrigin: { toRender: (x, z) => ({ x: x - 5, z }) } };
  const npcs = new NpcSystem({ scene: new THREE.Scene(), terrainView, assets: { load: () => assert.fail('no model is needed'), dispose() {} }, people: { open: async () => ({ parts, wardrobe }), wardrobe }, made, farAnimationLod: false, sharedClips: false, animationTelemetry: false });
  const manifest = made.cast(town('lumeshire'), { key: '7:a', culture: 'lumeshire' }).filter((record) => record.made).slice(0, 6);
  const camera = new THREE.PerspectiveCamera(), settle = async () => { for (let turn = 0; turn < 6; turn += 1) { npcs.setManifest(manifest); await Promise.all([...npcs.pending.values()]); } };
  await settle();
  assert.equal(npcs.entries.size, 6);
  assert.equal(installed.length, 1, 'one crowd for the town');
  const [crowd] = made.group.children, walked = new Set();
  for (let time = 0; time < 20; time += 0.05) {
    npcs.update(0.05, camera);
    for (const person of crowd.people) walked.add(person.doing);
  }
  assert.ok(walked.has('walk') && walked.size > 1);
  for (const { x, z, walker: { figure }, definition } of npcs.entries.values()) {
    assert.deepEqual([figure.x, figure.y, figure.z], [x - 5, 2, z]);
    assert.ok(definition.targetHeight > 1.4 && definition.targetHeight < 2.1);
  }
  npcs.setManifest(manifest.slice(0, 2));
  assert.equal(crowd.people.length, 2);
  npcs.setManifest([]);
  await new Promise((resolve) => { setTimeout(resolve); });
  assert.equal(made.group.children.length, 0, 'the crowd goes with its people');
  await settle();
  assert.equal(made.group.children.length, 1, 'and comes back with them');
  npcs.dispose();
}));

test('without the library the stand-ins stay', () => quiet(async () => {
  const made = new MadePeople({ settings, wardrobe, renderer: null, open: () => Promise.reject(new Error('gone')) }), records = town('lumeshire');
  made.ready();
  await new Promise((resolve) => { setTimeout(resolve); });
  assert.equal(made.ready(), true);
  assert.equal(made.cast(records, { key: '7:a', culture: 'lumeshire' }), records);
  assert.ok(made.covers({ name: 'Town' }) && !made.covers({ name: 'Town', outpost: 'camp' }) && !made.covers({ name: 'Other' }));
}));

test('all-town coverage coordinates guards, resumes walking and keeps outposts separate', () => quiet(async () => {
  const made = new MadePeople({ settings: { ...settings, towns: ['*'], jobs: { guard: 'guard' } }, wardrobe, renderer: null, open });
  assert.ok(made.covers({ name: 'Anywhere' }));
  assert.ok(!made.covers({ name: 'Camp', outpost: 'camp' }));
  made.ready();
  await new Promise(resolve => setTimeout(resolve));
  const records = made.cast([1, 2].map(seed => ({ seed, id: String(seed), trade: 'guard', race: 'human' })), { key: 'guards', culture: 'lumeshire' });
  const template = await made.load(records[0]);
  const walkers = records.map(record => made.add(record, template));
  const camera = new THREE.PerspectiveCamera();
  const move = (actor, x, walked = 0) => made.move(actor, { position: { x, y: 0, z: 0 }, yaw: 0 }, walked, 0.1);
  for (let i = 0; i < 30; i++) {
    move(walkers[0], 0);
    move(walkers[1], 1.5);
    made.update(0.1, camera);
  }
  assert.deepEqual(walkers.map(w => w.figure.doing), ['strike', 'block']);
  move(walkers[0], -0.1, 0.1);
  assert.deepEqual(walkers.map(w => w.figure.doing), ['walk', 'guard']);
  walkers.forEach(w => made.remove(w));
  made.dispose();
}));

test('a failed worker falls back for the visit and can retry when the town returns', () => quiet(async () => {
  let tries = 0;
  const made = new MadePeople({ settings, wardrobe, renderer: null, open: async () => ({
    ...await open(), createBuilder: () => ({ look: async () => { tries++; throw new Error('worker'); }, dispose() {} }),
  }) });
  made.ready();
  await new Promise(resolve => setTimeout(resolve));
  const record = { kind: 'made:demo', made: { plan: { bodies: [{}] } } };
  const host = { made, crowd: { load: async () => 'fallback' } };
  for (let i = 0; i < 2; i++) assert.equal(await NpcSystem.prototype.load.call(host, record), 'fallback');
  assert.equal(tries, 1);
  made.retain([]);
  assert.equal(await NpcSystem.prototype.load.call(host, record), 'fallback');
  assert.equal(tries, 2);
  made.dispose();
}));

test('town surface previews require an explicit supported mode', () => {
  const config = materialMode => resolveExplorationConfig({ libraryPeople: { materialMode } });
  assert.equal(resolveExplorationConfig({}).libraryPeople.materialMode, 'procedural');
  assert.equal(config('hybrid').libraryPeople.materialMode, 'hybrid');
  assert.throws(() => config('unknown'), /materialMode/);
});

test('opted in races keep their generator across shared bodies and palette rows', () => {
  assert.throws(() => resolveExplorationConfig({ libraryPeople: { realismRaces: ['unknown'] } }));
  const { realismRaces } = resolveExplorationConfig({ libraryPeople: { realismRaces: ['orc'], dialogueEnabled: true } }).libraryPeople;
  const records = ['orc', 'orc', 'goblin'].map((race, id) => ({ id, race, trade: 'neighbour', seed: 1 }));
  const cast = planTownBodies(records, { key: 'a', culture: library.CULTURE_IDS[0], bodies: 2, wardrobe, library, realismRaces });
  for (const { race, made: { body, colours, plan } } of cast) {
    assert.equal(plan.bodies[body].revision, race === 'orc' ? 4 : 2);
    assert.equal(plan.people[colours].revision, plan.bodies[body].revision);
  }
});

/** The mapping of this game before the library had one that a game can steer (until 2026-12-30). */
function formerRecipe(record, culture, { tools, anatomy, realismRaces }) {
  const { outfits } = wardrobe, professions = library.PROFESSIONS, known = record.person?.sex ?? outfits[record.trade]?.sex;
  const woman = known ? known === 'female' : Boolean(professions[record.trade]?.sex ?? (record.seed >>> 7) & 1);
  const profession = Object.hasOwn(professions, record.trade) ? record.trade : woman ? 'matron' : 'neighbour', right = tools[record.profession];
  return { revision: realismRaces.includes(record.race) ? 4 : anatomy.includes(record.race) ? 3 : 2, overrides: right ? { wear: { right, left: 'none' } } : undefined,
    npcId: String(record.id), race: record.race, sexPresentation: Number(woman), context: { profession, culture } };
}

test('everybody of the World Simulator looks as they did before the library made their recipes', () => {
  const folder = new URL('../public/world-sim/settlements/', import.meta.url), cultures = library.CULTURE_IDS;
  const options = { tools: { smith: 'hammer', farmhand: 'fork' }, anatomy: ['orc', 'goblin'], realismRaces: ['dwarf'] };
  let residents = 0;
  const seen = new Set();
  for (const [at, file] of readdirSync(folder).entries()) {
    const { residents: people } = JSON.parse(readFileSync(new URL(file, folder), 'utf8')), culture = cultures[at % cultures.length];
    residents += people.length;
    const records = castTown(people.map(({ id, sex, role, profession, workplace, identity }, index) => ({ id, role, profession, sector: workplace?.sector, seed: (index + 1) * 2654435761 >>> 0, person: { sex, ancestry: identity.ancestryId } })),
      { identity: { loreRealm: culture, cultureKey: null }, professions: [], wardrobe, guardsOnly: false, standInsOnly: true });
    for (const record of planTownBodies(records, { key: file, culture, bodies: people.length, wardrobe, library, ...options })) {
      if (!record.made) { assert.ok(!library.RACE_IDS.includes(record.race), `${record.id} was left out`); continue; }
      const former = formerRecipe(record, culture, options), recipe = record.made.plan.people[record.made.colours];
      assert.deepEqual(library.normalizeNpcRecipe(recipe), library.normalizeNpcRecipe(former), record.id);
      seen.add(`${recipe.revision}`).add(recipe.context.profession).add(recipe.overrides?.wear.right);
    }
  }
  assert.equal(residents, 1699);
  for (const case_ of ['2', '3', '4', 'matron', 'neighbour', 'hammer', 'fork']) assert.ok(seen.has(case_), `nobody covers ${case_}`);
});

/** The library's own worker, run in this thread. */
async function workerHere(asked) {
  const { self: before } = globalThis, scope = globalThis.self = { postMessage: () => {} };
  await import('@drusniel/procedural-npc/worker');
  globalThis.self = before;
  return () => {
    const worker = { onmessage: null, terminate() {}, postMessage(message) {
      asked.push(message);
      setImmediate(() => {
        scope.postMessage = (data, transfer) => worker.onmessage({ data: structuredClone(data, { transfer }) });
        scope.onmessage({ data: structuredClone(message) });
      });
    } };
    return worker;
  };
}

test('a second visit builds nobody, and leaving a town takes nothing from the next', () => quiet(async () => {
  assert.equal(resolveExplorationConfig().libraryPeople.cacheMiB, 0);
  assert.throws(() => resolveExplorationConfig({ libraryPeople: { cacheMiB: -1 } }));
  const asked = [], createWorker = await workerHere(asked), builders = [];
  const visits = async (cacheMiB) => {
    const made = new MadePeople({ settings: { ...settings, bodies: 3, cacheMiB }, wardrobe, renderer: null, open: async () => ({
      ...library, TownActivities, createNpcCrowd, createBuilder: (options) => builders[builders.push(createBuilder({ ...options, createWorker })) - 1],
    }) });
    made.ready();
    await settle();
    const [record] = made.cast(town('lumeshire'), { key: 'a', culture: 'lumeshire' }).filter((one) => one.made), looks = [], first = asked.length;
    for (let visit = 0; visit < 2; visit += 1) {
      const { standIn } = await made.load(record);
      looks.push(standIn.looks);
      made.update(0.1, new THREE.PerspectiveCamera());
      made.retain([]);
      await settle();
    }
    const state = builders.at(-1).state;
    made.dispose();
    return { built: asked.length - first, looks, state };
  };
  const kept = await visits(32);
  assert.equal(kept.built, 3);
  assert.deepEqual([kept.state.building, kept.state.waiting], [0, 0]);
  assert.ok(kept.state.bytes > 0 && kept.state.bytes <= 32 * 2 ** 20);
  assert.equal(kept.looks[1][0].middle.positions, kept.looks[0][0].middle.positions, 'the same numbers, not a copy');
  const fresh = await visits(0);
  assert.equal(fresh.built, 6, 'without a cache everybody is built anew');
  // Nothing that a crowd does has written to what is kept.
  assert.deepEqual(kept.looks[0].map(({ middle, far, motion }) => [middle, far, motion]), fresh.looks[0].map(({ middle, far, motion }) => [middle, far, motion]));
}));

test('a crowd asks no graphics card for more vertex buffers than all of them have', () => {
  // More, and the card refuses the pipeline: nobody nearer than their pictures is drawn, and only the console says so.
  for (const [race, revision] of [['human', 2], ['orc', 3]]) {
    const dna = library.resolveNpc(library.normalizeNpcRecipe({ npcId: 'buffers', race, revision }));
    const crowd = createNpcCrowd([{ dna, middle: library.buildMesh(dna, 'middle'), far: library.buildMesh(dna, 'far'), motion: library.bakeMotion(dna) }], { copies: 2, materialMode: 'procedural' });
    for (const mesh of crowd.children.filter((child) => child.isMesh)) {
      const read = buildShader(mesh).getAttributesArray().map(({ name }) => mesh.geometry.getAttribute(name)).filter(Boolean);
      const buffers = new Set(read.map((attribute) => (attribute.isInterleavedBufferAttribute ? attribute.data : attribute)));
      assert.ok(buffers.size <= 8, `${mesh.material.name} of a ${race} binds ${buffers.size}`);
    }
    crowd.dispose();
  }
});
