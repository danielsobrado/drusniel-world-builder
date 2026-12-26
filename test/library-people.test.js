import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import * as library from '@drusniel/procedural-npc';
import { createNpcCrowd } from '@drusniel/procedural-npc/three';
import { NpcSystem } from '../src/editor/actors/NpcSystem.js';
import { residentManifest } from '../src/editor/actors/ResidentManifest.js';
import { resolveExplorationConfig } from '../src/editor/exploration/ExplorationConfig.js';
import { MadePeople } from '../src/editor/people/made/MadePeople.js';
import { MADE, planTownBodies } from '../src/editor/people/made/planTownBodies.js';
import { parts, wardrobe } from './helpers/people.js';

const settings = { towns: ['Town'], bodies: 12, simplerMeters: 13, pictureMeters: 45 };
const town = (loreRealm, extra = {}) => residentManifest({ id: 7, name: 'Town', population: 14000, cellX: 1, cellZ: 1, loreRealm }, { tileSize: 4, worldSeed: 3, settings: { maxPerSettlement: 36, wanderRadius: 18 }, wardrobe, standInsOnly: true, ...extra });
const plan = (records, culture, bodies = 12) => planTownBodies(records, { key: '7:a', culture, bodies, wardrobe, library });

test('a town keeps within its bodies, and people keep race, sex and trade as far as those go', () => {
  for (const realm of library.CULTURE_IDS) for (const most of [1, 5, 12]) {
    const records = town(realm), cast = plan(records, realm, most), made = cast.filter((record) => record.made);
    assert.deepEqual(cast.map(({ id, x, z }) => [id, x, z]), records.map(({ id, x, z }) => [id, x, z]));
    const { bodies, people } = made[0].made.plan;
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
  ...library, createNpcCrowd,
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
