import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { resolveLocationCatalog } from '../src/editor/locations/LocationCatalog.js';
import { LocationRuntime } from '../src/editor/locations/LocationRuntime.js';
import { SettlementEntrances } from '../src/editor/locations/SettlementEntrances.js';
import { factionOf } from '../src/editor/locations/settlementFaction.js';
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
  assert.deepEqual(entrance.settlement, { id: 6, name: 'Town 6', realm: 'umbrakor', faction: 'houses' });
  assert.equal(entrances.at(gate.x + 3, gate.z), entrance);
  assert.equal(entrances.at(gate.x + 7, gate.z), null);
  assert.equal(entrances.of(lumish, TILE), null);
});

test('a dwarven town of Stonehold has a hold behind its mountain gate, its orc and drow neighbours none', () => {
  const [dwarves, orcs, drow] = [[54, 10], [253, 9], [112, 8]].map(([id, culture]) => town(id, culture, 'Stonehold', 9));
  const entrances = new SettlementEntrances(catalogOf().entrances, () => viewOf(dwarves, orcs, drow));
  const gate = dwarves.plan.buildings.find(({ assetId }) => assetId === 'stonehold/fortress-mountain-gate');
  const entrance = entrances.of(dwarves, TILE);
  assert.equal(entrance.label, 'Enter the hold of Town 54');
  assert.ok(entrance.reach > Math.max(gate.width, gate.depth) / 2 + 2, 'one can stand outside its walls and enter');
  assert.deepEqual([entrance.settlement.realm, entrance.settlement.faction], ['stonehold', 'mine']);
  assert.ok(orcs.plan.buildings.some(({ assetId }) => assetId === 'stonehold/fortress-mountain-gate'));
  assert.deepEqual([entrances.of(orcs, TILE), entrances.of(drow, TILE)], [null, null]);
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

test('a town belongs to the first faction that names it or whose claim it meets', () => {
  const factions = [
    { id: 'named', towns: ['Far'], claims: [] },
    { id: 'inland', towns: [], claims: [['capital'], ['citadel', 'not-port']] },
    { id: 'rest', towns: [], claims: [[]] },
  ];
  assert.equal(factionOf({ name: 'Near', citadel: true, port: false }, factions), 'inland');
  assert.equal(factionOf({ name: 'Near', citadel: true, port: true }, factions), 'rest');
  assert.equal(factionOf({ name: 'Near', capital: true, port: true }, factions), 'inland');
  assert.equal(factionOf({ name: 'Far', capital: true }, factions), 'named');
});

test('a city saved before its town had a faction is put right on the next visit', () => {
  const catalog = catalogOf(), town = { id: 6, name: 'Metasadhell', realm: 'umbrakor' };
  assert.equal(catalog.settlementSite(town).settlement.faction, 'houses');
  assert.equal(catalog.settlementSite({ ...town, faction: 'temple' }).settlement.faction, 'temple');
  assert.equal(catalog.settlementSite(town).settlement.faction, 'temple');
});

test('a broken entrance rule is named', () => {
  const broken = change => {
    const document = structuredClone(source);
    Object.assign(document.instancedLocations.settlementEntrances.umbrakor, change);
    return () => catalogOf(document);
  };
  const withLast = change => {
    const { factions } = source.instancedLocations.settlementEntrances.umbrakor;
    return broken({ factions: [...factions.slice(0, -1), { ...factions.at(-1), ...change }] });
  };
  assert.throws(withLast({ archetype: 'cellar' }), /settlement entrance umbrakor, faction houses names unknown archetype "cellar"/);
  assert.throws(withLast({ claims: [['moat']] }), /faction houses claims by unknown feature "moat"/);
  assert.throws(withLast({ claims: [['port']] }), /the last faction must claim every town/);
  assert.throws(withLast({ id: 'web' }), /names a faction twice/);
  assert.throws(broken({ factions: [] }), /needs at least one faction/);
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

test('guards who have had enough let nobody in, until they let it rest', () => {
  const { runtime, shown, entered } = runtimeAt(gateOf(umbra));
  let people = { name: 'Town 6', guards: { known: 6, turnAway: true } };
  runtime.simulated = () => ({ roster: { settlement: () => people } });
  const key = () => ({ code: runtime.catalog.policy.interactCode, repeat: false, stopImmediatePropagation() {} });
  runtime.surfaceFrame();
  runtime.handleKey(key());
  assert.match(shown.at(-1), /turn you away/);
  assert.deepEqual(entered, []);
  people = { name: 'Town 6' };
  runtime.surfaceFrame();
  runtime.handleKey(key());
  assert.deepEqual([shown.at(-1), entered], ['Enter Town 6 below', ['settlement-6']]);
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

test('a place below shows the simulated people of its town, also when they have lived on', () => {
  const { runtime } = runtimeAt({ x: 0, z: 0 }), shown = [], named = [];
  let people = null;
  runtime.simulated = () => ({ roster: { settlement: (id) => (id === 6 ? people : null) }, nameplate: { update: (met, feet) => shown.push([met, feet]) } });
  runtime.viewModeController.update = () => {};
  runtime.readSky = () => null;
  runtime.renderer = { render() {} };
  runtime.playerController.state = { x: 1, y: 3.6, z: 2, footY: 2 };
  runtime.state = 'inside';
  const residents = { named: null, met: ['somebody'], name(document) { this.named = document; named.push(document); } };
  runtime.current = { site: { settlement: { id: 6, name: 'Town 6' } }, residents, update() {}, exitNear: () => null };
  runtime.frame(0);
  assert.deepEqual(named, [], 'not loaded yet');
  const today = { name: 'Town 6' }, elsewhere = { name: 'Another map' }, tomorrow = { name: 'Town 6' };
  for (people of [today, today, elsewhere, tomorrow]) runtime.frame(0);
  assert.equal(named.length, 2);
  assert.equal(named[1], tomorrow);
  assert.deepEqual(shown.at(-1), [['somebody'], { x: 1, y: 2, z: 2 }]);
});
