import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { generateLocation } from '../src/editor/locations/LocationBuilder.js';
import { resolveLocationCatalog } from '../src/editor/locations/LocationCatalog.js';
import { LocationRuntime } from '../src/editor/locations/LocationRuntime.js';
import { SettlementEntrances } from '../src/editor/locations/SettlementEntrances.js';
import { LOCATION_GENERATORS } from '../src/editor/locations/generators/index.js';
import { planSettlement } from '../src/editor/world/settlements/SettlementPlanner.js';

const source = yaml.load(readFileSync('config/instanced-locations.yaml', 'utf8'));
const catalogOf = (document = source) => resolveLocationCatalog(structuredClone(document), { generatorKeys: Object.keys(LOCATION_GENERATORS) });
const TILE = 2;

/** A planned town at cell (100, 50), as the settlement view holds it. */
function town(id, culture, stateName, population = 4) {
  const settlement = { id, name: `Town ${id}`, culture, stateName, population, cellX: 100 * id, cellZ: 50 };
  return { settlement, plan: planSettlement({ settlement, worldSeed: 7 }) };
}
const umbra = town(6, 8, "Umbra'kor"), lumish = town(2, 3, 'Lumeshire');
const viewOf = (...towns) => ({ enabled: true, sites: new Map(towns.map(entry => [entry.settlement.id, entry])), terrainView: { worldStore: { tileSize: TILE } } });
const gateOf = ({ settlement, plan }) => {
  const gate = plan.buildings.find(b => b.assetId === 'umbrakor/depth-warden-gate');
  return { x: settlement.cellX * TILE + gate.x, z: -(settlement.cellZ * TILE + gate.z) };
};

test('an underground town is entered at its warden gate and nowhere else', () => {
  const entrances = new SettlementEntrances(catalogOf().entrances, () => viewOf(lumish, umbra));
  const gate = gateOf(umbra);
  const entrance = entrances.at(gate.x + 3, gate.z);
  assert.equal(entrance.label, 'Enter Town 6 below');
  assert.deepEqual(entrance.settlement, { id: 6, name: 'Town 6', realm: 'umbrakor' });
  assert.equal(entrances.at(gate.x + 3, gate.z), entrance);
  assert.equal(entrances.at(gate.x + 7, gate.z), null);
  assert.equal(entrances.of(lumish, TILE), null);
});

test('towns that are not planned yet, or a hidden view, offer nothing', () => {
  const { entrances: rules } = catalogOf();
  const gate = gateOf(umbra);
  assert.equal(new SettlementEntrances(rules, () => null).at(gate.x, gate.z), null);
  assert.equal(new SettlementEntrances(rules, () => ({ ...viewOf(umbra), enabled: false })).at(gate.x, gate.z), null);
  assert.equal(new SettlementEntrances(rules, () => viewOf({ settlement: umbra.settlement })).at(gate.x, gate.z), null);
});

test('each town has a city of its own, the same at every visit', () => {
  const catalog = catalogOf();
  const at = (id, name) => catalog.settlementSite({ id, name, realm: 'umbrakor' });
  assert.equal(at(6, 'Metasadhell'), at(6, 'Metasadhell'));
  assert.equal(at(6, 'Metasadhell').title, 'Metasadhell');
  assert.equal(at(6, 'Metasadhell').seed, catalogOf().settlementSite({ id: 6, name: 'Metasadhell', realm: 'umbrakor' }).seed);
  assert.notEqual(at(6, 'Metasadhell').seed, at(18, 'Cyvazin').seed);
  assert.equal(catalog.site('settlement-18').title, 'Cyvazin');
  assert.ok(!catalog.showcaseSites().some(({ id }) => id.startsWith('settlement-')));
  assert.throws(() => catalog.settlementSite({ id: 1, name: 'Elsewhere', realm: 'contia' }), /unknown settlement entrance "contia"/);
});

test('the way from the gate to the market and back out is walkable in a town city', () => {
  const site = catalogOf().settlementSite({ id: 6, name: 'Metasadhell', realm: 'umbrakor' });
  const { nav, spawns } = generateLocation(site, LOCATION_GENERATORS[site.generatorKey]);
  const step = 0.75, queue = [[spawns.entry.x, spawns.entry.z, spawns.entry.y]], seen = new Set();
  let market = false;
  while (queue.length && !market) {
    const [x, z, y] = queue.pop();
    market = Math.hypot(x, z + 72) < 4;
    for (const [dx, dz] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
      const { blocked, supportHeight } = nav.resolve({ start: { x, y, z }, displacement: { x: dx, z: dz } });
      const key = `${x + dx},${z + dz},${Math.round(supportHeight)}`;
      if (blocked || seen.has(key)) continue;
      seen.add(key);
      queue.push([x + dx, z + dz, supportHeight]);
    }
  }
  assert.ok(market);
});

test('a broken entrance rule is named', () => {
  const broken = change => {
    const document = structuredClone(source);
    Object.assign(document.instancedLocations.settlementEntrances.umbrakor, change);
    return () => catalogOf(document);
  };
  assert.throws(broken({ archetype: 'cellar' }), /settlement entrance umbrakor names unknown archetype "cellar"/);
  assert.throws(broken({ reach: 0 }), /needs a landmark, a label and a reach/);
});

function runtimeAt(position, saved = null) {
  const shown = [], entered = [];
  const view = { mode: 'walk', readFocusWorld: out => Object.assign(out, position) };
  const catalog = catalogOf();
  const runtime = new LocationRuntime({
    catalog, entrances: new SettlementEntrances(catalog.entrances, () => viewOf(umbra)), viewModeController: view, walkMode: 'walk',
    playerController: {}, prompt: { show: text => shown.push(text) }, floatingOrigin: { toCanonical: (x, z) => ({ x, z }) },
    storage: { getItem: () => JSON.stringify(saved), setItem() {} },
  });
  runtime.enter = async id => { entered.push(id); return true; };
  return { runtime, view, shown, entered };
}
const press = (extra = {}) => ({ code: 'KeyE', stopped: 0, stopImmediatePropagation() { this.stopped += 1; }, ...extra });

test('the prompt appears only to a walking player and the key goes down once', () => {
  const position = gateOf(umbra);
  const { runtime, view, shown, entered } = runtimeAt(position);
  // Not while a teleport, the entry curtain or an open panel holds the player.
  for (const flag of ['cutBlocked', 'entryBlocked', 'uiBlocked']) {
    runtime.playerController[flag] = true;
    runtime.surfaceFrame();
    assert.deepEqual(shown, [], flag);
    runtime.playerController[flag] = false;
  }
  runtime.surfaceFrame();
  runtime.surfaceFrame();
  assert.deepEqual(shown, ['Enter Town 6 below']);
  const held = press({ repeat: true }), typing = press({ target: { closest: () => ({}) } }), key = press();
  for (const event of [held, typing, key]) runtime.handleKey(event);
  assert.deepEqual([held.stopped, typing.stopped, key.stopped], [1, 0, 1]);
  assert.deepEqual(entered, ['settlement-6']);

  view.mode = 'edit';
  runtime.surfaceFrame();
  assert.equal(shown.at(-1), '');
  const elsewhere = press();
  runtime.handleKey(elsewhere);
  assert.equal(elsewhere.stopped, 0);
  assert.equal(entered.length, 1);
});

test('a session saved below a town resumes there, and one from a realm without entrances does not', async () => {
  const anchor = { x: 1, z: 2, yaw: 0, pitch: 0, mode: 'walk' };
  const saved = realm => ({ active: { siteId: 'settlement-6', anchor, settlement: { id: 6, name: 'Town 6', realm } }, sites: {} });
  const below = runtimeAt({ x: 0, z: 0 }, saved('umbrakor'));
  assert.equal(await below.runtime.restore(''), true);
  assert.deepEqual(below.entered, ['settlement-6']);
  assert.equal(below.runtime.anchor, below.runtime.record.active.anchor);
  const gone = runtimeAt({ x: 0, z: 0 }, saved('contia'));
  assert.equal(await gone.runtime.restore(''), false);
  assert.deepEqual(gone.entered, []);
});
