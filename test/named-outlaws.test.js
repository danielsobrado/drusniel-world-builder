import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { Group } from 'three';
import { ambush } from '../src/editor/actors/ambush.js';
import { banditBand } from '../src/editor/actors/BanditBand.js';
import { NpcSystem } from '../src/editor/actors/NpcSystem.js';
import { ResidentNameplate } from '../src/editor/actors/ResidentNameplate.js';
import { SettlementResidents } from '../src/editor/actors/SettlementResidents.js';
import { Combat } from '../src/editor/combat/Combat.js';
import { SlainPeople } from '../src/editor/combat/SlainPeople.js';
import { PlayerVitals } from '../src/editor/player/PlayerVitals.js';
import { LAIR_RULES } from '../src/worldIdentity/RegionBuildings.generated.js';
import { placeLairs, townOfLair } from '../src/editor/world/settlements/SettlementLairs.js';
import { parts, wardrobe } from './helpers/people.js';
import { waitFor } from './helpers/async.js';

const read = (file) => JSON.parse(readFileSync(`public/world-sim/${file}`, 'utf8'));
const documents = read('index.json').settlements.map(({ file }) => read(file)), TILE = 2, { bandits } = wardrobe;
const campOf = (document) => ({ id: 3_000_000 + document.sourceId, outpost: 'camp', name: '', population: 0, culture: 8, stateName: "Umbra'kor", cellX: 0, cellZ: 0 });
const bandOf = (document, named = document) => banditBand(campOf(document), { tileSize: TILE, worldSeed: 5, spots: null, wardrobe, named });
const sshanderi = documents.find(({ sourceId }) => sourceId === 60);

test('a camp is kept by the outlaws the simulator names in the town of its country, each of their own race', () => {
  let camps = 0;
  for (const document of documents) {
    if (!document.outlaws) continue;
    camps += 1;
    const band = bandOf(document), [least, most] = bandits.band;
    assert.ok(band.length >= least && band.length <= most, document.name);
    assert.equal(band.filter(({ professionTitle }) => professionTitle === 'Bandit Chief').length, 1);
    band.forEach(({ id, race, trade, seed, person, hostile }, index) => {
      const outlaw = document.outlaws[index];
      assert.deepEqual([id, race, person.name], [outlaw.id, wardrobe.raceOf(outlaw.identity.ancestryId), `${outlaw.name} ${outlaw.family}`]);
      assert.ok(wardrobe.look({ race, trade, seed }) && hostile.life > 0 && outlaw.role === 'outlaw');
    });
    assert.ok(!document.residents.some(({ id }) => document.outlaws.some((outlaw) => outlaw.id === id)), 'nobody is in town and at the camp');
  }
  assert.ok(camps > 60, `${camps} towns have outlaws`);
});

test('where the simulator knows of no camp it is kept by nameless people, and where all are gone by nobody', () => {
  const { outlaws: _outlaws, ...older } = sshanderi;
  for (const named of [null, older, { ...sshanderi, outlaws: null }]) assert.ok(bandOf(sshanderi, named).length >= bandits.band[0] && bandOf(sshanderi, named).every(({ person }) => person === null));
  assert.deepEqual(bandOf(sshanderi, { ...sshanderi, outlaws: [] }), []);
});

test('a lair knows its town', () => {
  const towns = Array.from({ length: 30 }, (_, index) => ({ id: index + 1, name: `Town ${index}`, culture: 1, stateName: 'Lumeshire', population: 2, cellX: index * 1400, cellZ: 0 }));
  const lairs = placeLairs({ settlements: towns, worldSeed: 7, tileSize: TILE, sampleGround: () => 4, isBuildable: () => true, tracksNear: () => [] }, LAIR_RULES);
  for (const lair of lairs) {
    const { cellX } = towns.find(({ id }) => id === townOfLair(lair));
    assert.ok(Math.abs(lair.cellX - cellX) * TILE < 3000);
  }
  assert.ok(lairs.length > 0);
});

test('a camp near the player asks for the people of its town, and keeps them loaded', () => {
  const camp = campOf(sshanderi), asked = [], shown = [];
  const field = { tileSize: TILE, entries: [], findById: () => null, candidates: () => [] };
  const residents = Object.assign(Object.create(SettlementResidents.prototype), {
    settings: { radiusMeters: 220, maxResidents: 56 }, manifests: new Map(), standIns: { wardrobe }, generator: { worldSeed: 5, ensureSettlementField: () => field }, terrainView: { worldStore: { tileSize: TILE } },
    people: { settlement: (id) => { asked.push(id); return id === 60 ? sshanderi : null; }, retain: (ids) => { residents.kept = ids; } }, npcs: { setManifest: (records) => shown.push(...records) },
  });
  Object.assign(field, { bucketCells: 1000, buckets: new Map([['0:0', [{ settlement: camp, reachCells: 10 }]]]), findById: () => null, entries: [] });
  residents.refresh({ x: 0, z: 0 });
  assert.deepEqual([asked, [...residents.kept]], [[60], [60]]);
  assert.deepEqual(shown.map(({ id }) => id), sshanderi.outlaws.map(({ id }) => id));
});

test('an outlaw with a name who is slain lies there, is named no more, and never comes back', async () => {
  const config = yaml.load(readFileSync('config/combat.yaml', 'utf8')), slainPeople = new SlainPeople(null), combat = new Combat({ config, vitals: new PlayerVitals(), level: 'normal', slainPeople });
  const terrainView = { getCanonicalHeight: () => 0, getCanonicalWater: () => null, floatingOrigin: { toRender: (x, z) => ({ x, z }) } };
  const npcs = new NpcSystem({ scene: new Group(), terrainView, combat, assets: { dispose() {} }, people: { open: async () => ({ parts, wardrobe }) }, farAnimationLod: false, sharedClips: false, animationTelemetry: false });
  const band = bandOf(sshanderi), show = async (arrivals = band.length) => { for (let round = 0; round < arrivals; round += 1) { npcs.setManifest(band); await waitFor(() => npcs.entries.size >= round + 1, { label: 'outlaw to arrive' }); } };
  combat.foes = () => npcs.foes();
  await show();
  const [chief] = npcs.entries.values(), nearest = () => ResidentNameplate.prototype.nearest.call({ settings: { nameplateMeters: 4 } }, [chief], chief);
  assert.equal(chief.name, chief.record.person.name);
  assert.equal(nearest(), chief);
  const spot = { ...chief.position }, context = { origin: spot, target: { x: chief.position.x, y: 0, z: chief.position.z }, caster: spot, direction: { x: 0, y: 0, z: 1 }, forward: { x: 0, y: 0, z: 1 }, right: { x: 1, y: 0, z: 0 } };
  for (let round = 0; round < 12; round += 1) combat.cast('grimoire', 'blight', context);
  for (let at = 0; at < 2; at += 1 / 30) { npcs.update(1 / 30, null, null); combat.update(1 / 30); }
  assert.ok(chief.vigour.slain && slainPeople.has(chief.record.id) && nearest() === null);
  await show();
  assert.ok(npcs.entries.has(chief.record.id), 'the body is not taken away at once');
  for (let at = 0; at < config.foes.lies + 3; at += 1 / 30) { npcs.update(1 / 30, null, null); combat.update(1 / 30); }
  combat.seconds += config.foes.returns * 3;
  // The blight takes the whole camp; only those still living come back, and no one slain does.
  await show(band.filter(({ id }) => !slainPeople.has(id)).length);
  npcs.setManifest(band);
  assert.ok(!npcs.entries.has(chief.record.id));
  npcs.dispose();
});

test('who has sworn revenge waits outside the town and not at the camp, each day elsewhere, on ground that bears them', () => {
  const [chief, ...others] = sshanderi.outlaws, named = { ...sshanderi, outlaws: [...others, { ...chief, avenger: true }] }, town = { ...campOf(sshanderi), id: 60, outpost: undefined };
  const place = { named, wardrobe, centre: { x: 100, z: -50 }, reach: 40, standsOn: (_x, z) => z > -50 };
  assert.ok(!bandOf(sshanderi, named).some(({ id }) => id === chief.id));
  const [avenger, ...none] = ambush(town, place), far = ({ x, z }) => Math.hypot(x - 100, z + 50);
  assert.deepEqual([avenger.id, avenger.professionTitle, none.length], [chief.id, 'Avenger', 0]);
  assert.ok(Math.abs(far(avenger) - 40 - bandits.avenger.waits) < 1e-9 && avenger.z > -50);
  assert.ok(avenger.hostile.notice > bandits.notice && avenger.hostile.leash > bandits.leash && wardrobe.look(avenger));
  const [today, tomorrow] = [0, 1].map((later) => ambush(town, { ...place, standsOn: () => true, named: { ...named, day: named.day + later } })[0]);
  assert.ok(Math.hypot(tomorrow.x - today.x, tomorrow.z - today.z) > 1);
  assert.deepEqual([ambush(town, { ...place, named: sshanderi }), ambush(town, { ...place, standsOn: () => false }), ambush(town, { ...place, named: null })], [[], [], []]);
});

test('only those see the player who are near enough, alive, and have neither hill nor house between', () => {
  const at = (id, x, more) => [id, { x, z: 0, record: { id, person: {} }, ...more }];
  const npcs = Object.assign(Object.create(NpcSystem.prototype), { terrainView: { getCanonicalHeight: (x) => (x > 12 && x < 16 ? 6 : 0) }, canStand: (x) => !(x < -6 && x > -9), stranger: { x: 0, z: 0 },
    entries: new Map([at('near', 8), at('behind the hill', 20), at('behind the house', -14), at('slain before', 3, { vigour: { slain: true } }), at('the slain', 4), at('nameless', 5, { record: { id: 'nameless' } })]) });
  const seen = (metres) => npcs.witnesses({ record: { id: 'the slain' } }, metres, 1.6);
  assert.deepEqual([seen(45), seen(5)], [['near'], []]);
  npcs.stranger = null;
  assert.deepEqual(seen(45), []);
});
