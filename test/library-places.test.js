import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import * as THREE from 'three/webgpu';
import { resolveExplorationConfig } from '../src/editor/exploration/ExplorationConfig.js';
import { generateLocation } from '../src/editor/locations/LocationBuilder.js';
import { LOCATION_GENERATORS } from '../src/editor/locations/generators/index.js';
import { LocationResidents } from '../src/editor/locations/residents/LocationResidents.js';
import { BodyShop } from '../src/editor/people/made/BodyShop.js';
import { buildShader } from './helpers/buildShader.js';
import { openNpcLibrary } from './helpers/npcLibrary.js';
import { wardrobe } from './helpers/people.js';
import { holds } from './helpers/stoneholdTowns.js';

const settings = { ...resolveExplorationConfig(yaml.load(readFileSync('config/exploration.yaml', 'utf8'))).libraryPeople, bodies: 4 };
const [{ id, site }] = holds, builder = generateLocation(site, LOCATION_GENERATORS[site.generatorKey]);
const { settlements } = JSON.parse(readFileSync('public/world-sim/index.json', 'utf8'));
const document = JSON.parse(readFileSync(`public/world-sim/${settlements.find(({ sourceId }) => sourceId === Number(id)).file}`, 'utf8'));
const place = (bodies) => new LocationResidents({ builder, lighting: site.lighting, bodies, hour: 12, rules: site.params.people });
const shop = (open = openNpcLibrary) => new BodyShop({ settings, wardrobe, renderer: null, open });

test('a hold is peopled by the library, where its people stand and in the light of the place', async () => {
  const bodies = shop(), residents = place(bodies), camera = new THREE.PerspectiveCamera();
  await residents.embody();
  const { drawn } = residents;
  assert.ok(drawn.length > 0 && drawn.every(({ body }) => body));
  for (let at = 0; at < 100; at += 1) residents.update(0.1, 12, [], camera);
  const done = new Set();
  for (const { person, body: { figure } } of drawn) {
    assert.deepEqual([figure.x, figure.y, figure.z, figure.yaw], [person.x, person.y, person.z, person.yaw]);
    assert.ok(figure.light.every(Number.isFinite) && figure.light[7] === Math.fround(person.shown));
    assert.equal(figure.doing === 'walk', person.here !== person.next);
    done.add(figure.doing);
  }
  assert.ok(done.size > 1, [...done].join());
  residents.dispose();
  assert.equal(residents.figures.group.parent, null);
  bodies.dispose();
});

test('people of a place get bodies again when the simulator names them, and keep those they have until then', async () => {
  const bodies = shop(), residents = place(bodies);
  await residents.embody();
  const before = residents.figures;
  residents.name(document);
  assert.equal(residents.figures, before);
  residents.update(0.1, 12, [], new THREE.PerspectiveCamera());
  for (let turn = 0; turn < 50 && residents.figures === before; turn += 1) await new Promise((resolve) => { setTimeout(resolve, 10); });
  assert.notEqual(residents.figures, before);
  assert.equal(before.crowd.parent, null);
  assert.ok(residents.drawn.every(({ body }) => residents.figures.crowd.people.includes(body.figure)));
  residents.update(0.1, 12, [], new THREE.PerspectiveCamera());
  residents.dispose();
  bodies.dispose();
});

test('where bodies cannot be built nobody is seen and nothing breaks, and a place that was left takes none', async () => {
  const { warn } = console;
  console.warn = () => {};
  try {
    for (const open of [async () => ({ ...await openNpcLibrary(), createBuilder: () => ({ look: async () => { throw new Error('worker'); }, dispose() {} }) }), () => Promise.reject(new Error('gone'))]) {
      const residents = place(shop(open));
      await residents.embody();
      residents.update(0.1, 12, [], new THREE.PerspectiveCamera());
      assert.equal(residents.figures, null);
      residents.dispose();
    }
    const residents = place(shop()), asked = residents.embody();
    residents.dispose();
    await asked;
    assert.equal(residents.figures, null);
  } finally { console.warn = warn; }
});

test('the light of a place compiles for people of the library, within the buffers of any graphics card', async () => {
  const bodies = shop(), residents = place(bodies);
  await residents.embody();
  const mesh = residents.figures.crowd.children.find((child) => child.isMesh && child.geometry.getAttribute('npcLight'));
  const read = buildShader(mesh).getAttributesArray().map(({ name }) => mesh.geometry.getAttribute(name)).filter(Boolean);
  assert.ok(new Set(read.map((attribute) => (attribute.isInterleavedBufferAttribute ? attribute.data : attribute))).size <= 8);
  assert.ok(read.includes(mesh.geometry.getAttribute('npcLight2')));
  residents.dispose();
  bodies.dispose();
});
