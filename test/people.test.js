import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import * as THREE from 'three/webgpu';
import { CULTURE_IDS, PROFESSIONS, RACE_IDS } from '@drusniel/procedural-npc';
import { residentManifest } from '../src/editor/actors/ResidentManifest.js';
import { LOCATION_GENERATORS } from '../src/editor/locations/generators/index.js';
import { generateLocation } from '../src/editor/locations/LocationBuilder.js';
import { ResidentRoutines } from '../src/editor/locations/residents/ResidentRoutines.js';
import { Bestiary } from '../src/editor/creatures/Bestiary.js';
import { beastGeometry } from '../src/editor/creatures/beastGeometry.js';
import { Crowd } from '../src/editor/people/Crowd.js';
import { config, wardrobe } from './helpers/people.js';
import { catalog } from './helpers/umbrakorTowns.js';

const { regions } = yaml.load(readFileSync('config/region-peoples.yaml', 'utf8'));
const { loreRealms } = yaml.load(readFileSync('config/visual-identity.yaml', 'utf8'));

test('the library has a body for every race of every region, the dyes of every realm and the clothes of every trade', () => {
  const everyday = new Set(Object.values(config.folk).flat());
  for (const race of config.races) assert.ok(RACE_IDS.includes(race), race);
  for (const trade of Object.keys(config.outfits)) assert.ok(Object.hasOwn(PROFESSIONS, trade) || everyday.has(trade), trade);
  for (const { towns } of Object.values(regions)) for (const shares of Object.values(towns)) for (const race of Object.keys(shares)) assert.ok(wardrobe.raceOf(race), race);
  for (const [realm, { residentProfessions }] of Object.entries(loreRealms)) {
    assert.ok(CULTURE_IDS.includes(realm) && config.champions[realm], realm);
    for (const { id } of residentProfessions) assert.ok(wardrobe.knows(id), `${realm}: ${id}`);
  }
});

test('a crowd draws those alike together, and keeps everyone when some leave', () => {
  const bestiary = new Bestiary(yaml.load(readFileSync('config/wildlife.yaml', 'utf8'))), [kind] = Object.keys(bestiary.species);
  const crowd = new Crowd({ geometryOf: ({ plan }) => beastGeometry(plan), material: new THREE.MeshBasicMaterial() }), add = (seed) => crowd.add({ ...bestiary.look(kind, seed), key: 'same' });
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

for (const { id, generatorKey, params, seed } of catalog.showcaseSites().filter(({ params: { people } }) => people)) {
  test(`${id} has its people, who can all be where they are`, () => {
    const { residents: { walks, people }, nav } = generateLocation(catalog.site(id), LOCATION_GENERATORS[generatorKey]);
    assert.ok(people.length >= Math.min(8, params.people.count ?? 8), `${people.length} people`);
    for (const person of people) assert.ok(wardrobe.knows(person.trade) && wardrobe.raceOf(person.race));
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
  assert.equal(people[0].trade, 'paladin');
  assert.equal(people.filter(({ trade }) => trade === 'paladin').length, 1);
});
