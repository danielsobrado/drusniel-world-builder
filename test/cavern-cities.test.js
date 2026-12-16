import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { generateLocation } from '../src/editor/locations/LocationBuilder.js';
import { resolveLocationCatalog } from '../src/editor/locations/LocationCatalog.js';
import { TownNeeds } from '../src/editor/locations/TownNeeds.js';
import { cavernFaults } from '../src/editor/locations/generators/cavern/cavernFaults.js';
import { cityProgramme } from '../src/editor/locations/generators/cavern/cityProgramme.js';
import { planCavern } from '../src/editor/locations/generators/cavern/planCavern.js';
import { turned, turnedPoint } from '../src/editor/locations/generators/cavern/TurnedBuilder.js';
import { LOCATION_GENERATORS } from '../src/editor/locations/generators/index.js';

const catalog = resolveLocationCatalog(yaml.load(readFileSync('config/instanced-locations.yaml', 'utf8')), { generatorKeys: Object.keys(LOCATION_GENERATORS) });
const exported = JSON.parse(readFileSync(`public/${catalog.policy.townNeeds}`, 'utf8'));
const EYE = 1.6, STEP = 0.75;

const cities = Object.entries(exported.towns).map(([id, needs]) => {
  const base = catalog.settlementSite({ id: Number(id), name: needs.name, realm: 'umbrakor' });
  const site = { ...base, params: { ...base.params, needs } };
  const programme = cityProgramme(needs, site.params.town);
  return { id, needs, site, programme, plan: planCavern(programme, site.seed) };
});

/** Every spot a walker reaches from the gate. */
function walk({ nav, spawns: { entry } }) {
  const queue = [[0, 0, entry.y]], seen = new Map([['0,0', [{ x: entry.x, y: entry.y, z: entry.z }]]]);
  while (queue.length) {
    const [i, j, y] = queue.pop(), x = entry.x + i * STEP, z = entry.z + j * STEP;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const { blocked, position, supportHeight } = nav.resolve({ start: { x, y, z }, displacement: { x: di * STEP, z: dj * STEP } });
      const key = `${i + di},${j + dj}`, known = seen.get(key) ?? [];
      if (blocked || known.some(spot => Math.abs(spot.y - supportHeight) < 1)) continue;
      seen.set(key, [...known, { x: position.x, y: supportHeight, z: position.z }]);
      queue.push([i + di, j + dj, supportHeight]);
    }
  }
  return [...seen.values()].flat();
}

test('every underground town gets a sound city, and no two are alike', () => {
  assert.equal(cities.length, 62);
  for (const { id, plan } of cities) assert.deepEqual(cavernFaults(plan), [], `town ${id}`);
  const layouts = cities.map(({ plan: { form, market, districts } }) => JSON.stringify([form, market.at, districts.map(({ role, at }) => [role, at])]));
  assert.equal(new Set(layouts).size, cities.length);
  const forms = Map.groupBy(cities, ({ plan }) => plan.form);
  assert.deepEqual([...forms.keys()].sort(), ['canyon', 'island', 'pillar', 'terraces']);
  for (const [form, { length }] of forms) assert.ok(length >= 5, `${form}: ${length}`);
});

test('a plan depends on the seed and the programme alone', () => {
  const [{ programme, site, plan }] = cities;
  assert.deepEqual(planCavern(programme, site.seed), plan);
  assert.notDeepEqual(planCavern(programme, site.seed + 1), plan);
});

test('a city holds what the simulator says the town has', () => {
  for (const { id, needs, programme, plan } of cities) {
    const roles = plan.districts.map(({ role }) => role);
    assert.equal(plan.boats.length > 0, Boolean(needs.businesses.fishery), `boats in town ${id}`);
    assert.equal(roles.includes('compound'), Boolean(needs.businesses.garrison || needs.businesses['merchant-house']), `compound in town ${id}`);
    assert.equal(plan.obelisk !== null, Boolean(needs.businesses.temple), `temple in town ${id}`);
    assert.equal(plan.districts.find(({ role }) => role === 'beds').rows, programme.bedRows);
  }
  const bySize = cities.toSorted((a, b) => a.needs.population - b.needs.population);
  assert.ok(bySize.at(-1).programme.houses > bySize[0].programme.houses * 2);
  assert.ok(bySize.at(-1).programme.storeys[1] > bySize[0].programme.storeys[1]);
});

/** Metres from a point to a way. */
const toWay = ({ x, z }, { from, to }) => {
  const dx = to.x - from.x, dz = to.z - from.z;
  const t = Math.max(0, Math.min(1, ((x - from.x) * dx + (z - from.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - from.x - dx * t, z - from.z - dz * t);
};

test('nothing solid stands in a way, in any city', () => {
  for (const { id, plan: { floor, roads, market } } of cities) {
    assert.ok(floor.ways.length > roads.length * 3 && floor.solids.length > 40, `town ${id}`);
    for (const { at, radius } of floor.solids) {
      for (const way of floor.ways) assert.ok(toWay(at, way) >= way.width / 2 + radius, `town ${id}: ${JSON.stringify(at)}`);
    }
    assert.ok(market.ring.length >= 4, `town ${id}`);
  }
});

for (const form of ['canyon', 'island', 'pillar', 'terraces']) {
  test(`every place in a ${form} city can be walked to from the gate`, () => {
    const { site, plan } = cities.find(({ plan: { form: own } }) => own === form);
    const city = generateLocation(site, LOCATION_GENERATORS[site.generatorKey]);
    const ground = walk(city);
    for (const { role = 'market', at, radius = 20 } of [plan.market, ...plan.districts]) {
      const reached = ground.filter(({ x, y, z }) => Math.hypot(x - at.x, z - at.z) < radius && Math.abs(y - at.y) < 1.2);
      assert.ok(reached.length >= 40, `${role}: ${reached.length}`);
    }
    const inRock = ground.filter(({ x, y, z }) => city.grid.sample(x, y + EYE, z) < 0);
    assert.ok(inRock.length <= ground.length * 0.002, `${inRock.length} of ${ground.length} spots put the eye in rock`);
  });
}

test('a turned builder moves props, lights and walkable ground together', () => {
  const at = { x: 10, y: 2, z: -20 }, yaw = 0.7, calls = [];
  const b = turned({ light: p => calls.push(p), flame: p => calls.push(p), nav: { block: p => calls.push(p), addRect: (p, l, w, own) => calls.push({ ...p, own }) } }, at, yaw);
  const local = { x: 13, y: 2, z: -16 }, expected = turnedPoint(at, yaw, [3, 0, 4]);
  b.light(local); b.flame(local); b.nav.block(local); b.nav.addRect(local, 5, 2);
  for (const { x, y, z } of calls) assert.deepEqual([x, y, z].map(v => v.toFixed(9)), [expected.x, expected.y, expected.z].map(v => v.toFixed(9)));
  assert.equal(calls[3].own, -yaw);
  const untouched = {};
  assert.equal(turned(untouched, at, 0), untouched);
});

test('town needs load once, match by name, and a failed load is tried again', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  let loads = 0, online = false;
  const needs = new TownNeeds({ url: 'needs.json', fetch: async () => { loads += 1; return online ? { ok: true, json: async () => exported } : { ok: false, status: 503 }; } });
  assert.equal(await needs.of({ id: 6, name: 'Metasadhell' }), null);
  assert.equal(warn.mock.callCount(), 1);
  online = true;
  assert.equal((await needs.of({ id: 6, name: 'Metasadhell' })).population, exported.towns[6].population);
  assert.equal(await needs.of({ id: 6, name: 'A town on another map' }), null);
  assert.equal(await needs.of({ id: 99999, name: 'Nowhere' }), null);
  assert.equal(loads, 2);
});

test('a town the export does not cover still gets a city', () => {
  const { params, seed } = catalog.settlementSite({ id: 99999, name: 'Nowhere', realm: 'umbrakor' });
  assert.deepEqual(cavernFaults(planCavern(cityProgramme(params.needs, params.town), seed)), []);
});
