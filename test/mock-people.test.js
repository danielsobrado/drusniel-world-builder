import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import * as THREE from 'three/webgpu';
import { residentManifest } from '../src/editor/actors/ResidentManifest.js';
import { NpcSystem } from '../src/editor/actors/NpcSystem.js';
import { LOCATION_GENERATORS } from '../src/editor/locations/generators/index.js';
import { generateLocation } from '../src/editor/locations/LocationBuilder.js';
import { ResidentRoutines } from '../src/editor/locations/residents/ResidentRoutines.js';
import { Crowd } from '../src/editor/people/Crowd.js';
import { figureGeometry, figuresFrom } from '../src/editor/people/figureGeometry.js';
import { PeopleLibrary } from '../src/editor/people/PeopleLibrary.js';
import { ROLE } from '../src/editor/people/PeopleParts.js';
import { config, parts, wardrobe } from './helpers/people.js';
import { catalog } from './helpers/umbrakorTowns.js';

const { regions } = yaml.load(readFileSync('config/region-peoples.yaml', 'utf8'));
const { loreRealms } = yaml.load(readFileSync('config/visual-identity.yaml', 'utf8'));

test('every race of every region can be drawn, and every profession of the lore has its clothes', () => {
  for (const { towns } of Object.values(regions)) for (const shares of Object.values(towns)) for (const race of Object.keys(shares)) assert.ok(config.races[race] ?? config.races[config.kin[race]], race);
  for (const [realm, { residentProfessions }] of Object.entries(loreRealms)) {
    assert.ok(config.folk[realm] ?? config.folk.anywhere, realm);
    for (const { id } of residentProfessions) assert.ok(wardrobe.knows(id), `${realm}: ${id}`);
  }
});

test('everybody stands on the ground, one metre to the crown, within the budget of a figure', () => {
  for (const trade of Object.keys(config.outfits)) for (const race of ['human', 'dwarf', 'darkElf', 'goblin', 'orc', 'rakhnid', 'serpent']) {
    const look = wardrobe.look({ race, trade, seed: 5 }), geometry = figureGeometry(parts, look.race, look.outfit, look.head), name = `${race} ${trade}`;
    assert.ok(geometry.index.count / 3 < 5000, `${name}: ${geometry.index.count / 3} triangles`);
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox;
    assert.ok(Math.abs(min.y) < 0.2, `${name}: feet at ${min.y.toFixed(2)}`);
    assert.ok(max.y > 0.93, `${name}: ${max.y.toFixed(2)} tall`);
    for (const { array } of Object.values(geometry.attributes)) assert.ok(array.every(Number.isFinite), name);
    const roles = new Set(Array.from({ length: geometry.attributes.tint.count }, (_, index) => geometry.attributes.tint.getW(index)));
    for (const role of roles) assert.ok(Object.values(ROLE).includes(role), `${name}: role ${role}`);
  }
});

test('a person looks the same each time, and people differ', () => {
  const look = (seed) => wardrobe.look({ race: 'dwarf', trade: 'neighbour', seed });
  assert.deepEqual(look(77), look(77));
  assert.ok(new Set(Array.from({ length: 40 }, (_, seed) => JSON.stringify([look(seed * 911).cloth, look(seed * 911).hair, look(seed * 911).head]))).size > 12);
  assert.throws(() => look.call(null, 1) && wardrobe.look({ race: 'dwarf', trade: 'astronaut', seed: 1 }));
  assert.equal(wardrobe.look({ race: 'dwarf', trade: 'venemora-priestess', seed: 3 }).key.split('/')[0], 'darkElf', 'the temple takes its own');
});

test('a crowd draws those alike together, and keeps everyone when some leave', () => {
  const crowd = new Crowd({ geometryOf: figuresFrom(parts), material: new THREE.MeshBasicMaterial() }), add = (seed) => crowd.add({ ...wardrobe.look({ race: 'orc', trade: 'clan-kin', seed }), key: 'same' });
  const all = Array.from({ length: 11 }, (_, index) => add(index)), [mesh] = crowd.group.children;
  assert.equal(crowd.group.children.length, 1);
  all.forEach((person, index) => crowd.write(person, [index, 0, 0, 0], [0, 0, 0, 1]));
  crowd.remove(all[2]);
  crowd.remove(all[10]);
  assert.equal(crowd.group.children[0].geometry.instanceCount, 9);
  const at = (person) => person.set.data.array[person.index * 28];
  for (const index of [0, 1, 3, 9]) assert.equal(at(all[index]), index);
  assert.ok(Object.values(mesh.geometry.attributes).length > 4 && new Set(Object.values(mesh.geometry.attributes).map((attribute) => attribute.data ?? attribute)).size <= 8);
});

test('without its file the people are missing and nothing else', async () => {
  const library = new PeopleLibrary({ config, urlOf: (path) => `/${path}`, load: async () => ({ ok: false, status: 404 }) }), { warn } = console;
  console.warn = () => {};
  assert.equal(await library.open(), null);
  console.warn = warn;
});

for (const { id, generatorKey, params, seed } of catalog.showcaseSites().filter(({ params: { people } }) => people)) {
  test(`${id} has its people, who can all be where they are`, () => {
    const { residents: { walks, people }, nav } = generateLocation(catalog.site(id), LOCATION_GENERATORS[generatorKey]);
    assert.ok(people.length >= Math.min(8, params.people.count ?? 8), `${people.length} people`);
    for (const person of people) assert.ok(wardrobe.look(person).key);
    const routines = new ResidentRoutines({ walks, people, hour: 12 });
    for (let time = 0; time < 40; time += 0.2) {
      routines.update(0.2, 12);
      for (const { x, y, z, record } of routines.people) assert.ok(nav.standAt(x, z, y + 0.35) !== null, `${id} ${seed}: a ${record.trade} off the ground`);
    }
  });
}

const SETTINGS = { maxPerSettlement: 36, wanderRadius: 18 };
const town = (loreRealm, extra = {}) => residentManifest({ id: 7, name: 'Town', population: 4000, cellX: 1, cellZ: 1, loreRealm, ...extra }, { tileSize: 4, worldSeed: 3, settings: SETTINGS, wardrobe });

test('each realm fills its towns with its own people', () => {
  const races = (realm) => Object.entries(town(realm).reduce((count, { race = 'human' }) => ({ ...count, [race]: (count[race] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).map(([race]) => race);
  assert.deepEqual(['lumeshire', 'stonehold', 'elenoria', 'contia', 'frostgard', 'zuraldi'].map((realm) => races(realm)[0]), ['human', 'dwarf', 'elf', 'human', 'human', 'human']);
  assert.ok(races('grukmar').length >= 3, 'Grukmar is plural');
  const people = town('lumeshire', { capital: true });
  assert.equal(people[0].kind, 'paladin');
  assert.ok(people.some(({ kind }) => kind === 'villager') && new Set(people.map(({ kind }) => kind)).size > 8, 'our own villager stays among many others');
  assert.ok(residentManifest({ id: 7, name: 'Town', population: 4000, cellX: 1, cellZ: 1 }, { tileSize: 4, worldSeed: 3, settings: SETTINGS }).every(({ kind }) => kind === 'villager'));
});

test('the town system walks stand-ins without a model of their own, and lets them go', async () => {
  const library = { open: async () => ({ parts, wardrobe }), wardrobe };
  const terrainView = { getCanonicalHeight: () => 2, floatingOrigin: { toRender: (x, z) => ({ x, z }) } };
  const npcs = new NpcSystem({ scene: new THREE.Scene(), terrainView, assets: { load: () => assert.fail('no model is needed'), dispose() {} }, people: library, farAnimationLod: false, sharedClips: false, animationTelemetry: false });
  const manifest = town('grukmar').filter(({ race }) => race).slice(0, 6), camera = { position: new THREE.Vector3() };
  for (let turn = 0; turn < 6; turn += 1) { npcs.setManifest(manifest); await Promise.all([...npcs.pending.values()]); }
  assert.equal(npcs.entries.size, 6);
  const before = [...npcs.entries.values()].map(({ x, z }) => [x, z]);
  for (let time = 0; time < 20; time += 0.05) npcs.update(0.05, camera);
  assert.ok([...npcs.entries.values()].some(({ x, z }, index) => Math.hypot(x - before[index][0], z - before[index][1]) > 2));
  npcs.setManifest(manifest.slice(0, 2));
  assert.equal(npcs.entries.size, 2);
  npcs.dispose();
});
