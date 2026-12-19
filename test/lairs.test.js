import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { lairsOf } from '../scripts/generate-region-peoples.mjs';
import { NpcSystem } from '../src/editor/actors/NpcSystem.js';
import { Combat } from '../src/editor/combat/Combat.js';
import { PlayerVitals } from '../src/editor/player/PlayerVitals.js';
import { Group } from 'three';
import { parts, wardrobe as clothes } from './helpers/people.js';
import { banditBand } from '../src/editor/actors/BanditBand.js';
import { Wardrobe } from '../src/editor/people/Wardrobe.js';
import { LAIR_RULES } from '../src/worldIdentity/RegionBuildings.generated.js';
import { formedSolids } from '../src/editor/world/settlements/formed/FormedKinds.js';
import { BEAST_DEN, LAIRS } from '../src/editor/world/settlements/lairs/LairKinds.js';
import { denForm } from '../src/editor/world/settlements/lairs/denForm.js';
import { buildingEntry, buildingOpeningZones } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { gatheringSpots } from '../src/editor/world/settlements/SettlementGathering.js';
import { rect, rectsOverlap } from '../src/editor/world/settlements/SettlementGeometry.js';
import { placeLairs } from '../src/editor/world/settlements/SettlementLairs.js';
import { SettlementOccupancy } from '../src/editor/world/settlements/SettlementOccupancy.js';
import { planSettlement } from '../src/editor/world/settlements/SettlementPlanner.js';
import { LAIR, SETTLEMENT_STYLES, settlementProfile } from '../src/editor/world/settlements/SettlementProfile.js';
import { buildSettlementMeshData } from '../src/editor/world/settlements/view/SettlementMeshData.js';
import { settlementSkylineArrays } from '../src/editor/world/settlements/view/SettlementSkylineGeometry.js';
import { waitFor } from './helpers/async.js';

const TILE = 2, ROAD_X = 900, KINDS = Object.keys(LAIRS);
const town = (id, cellX, cellZ, extra = {}) => ({ id, name: `Town ${id}`, culture: 1, stateName: 'Lumeshire', population: 2, citadel: true, cellX, cellZ, ...extra });
const towns = Array.from({ length: 40 }, (_, index) => town(index + 1, (index % 8) * 1400, Math.floor(index / 8) * 1500));
const hills = (x, z) => 40 + Math.sin(x / 90) * 3 + Math.cos(z / 70) * 3;
const world = (change = {}) => ({
  settlements: towns, worldSeed: 7, tileSize: TILE, sampleGround: (x, z) => hills(x * TILE, z * TILE), isBuildable: () => true,
  tracksNear: (x, z, radius) => (Math.abs(x * TILE - ROAD_X) < radius * TILE ? [{}] : []), ...change,
});
const metres = (a, b) => Math.hypot(a.cellX - b.cellX, a.cellZ - b.cellZ) * TILE;

test('lairs keep to their rules: how many, how far from towns, roads and one another', () => {
  for (let worldSeed = 1; worldSeed <= 6; worldSeed += 1) {
    const lairs = placeLairs(world({ worldSeed }), LAIR_RULES);
    for (const kind of ['den', 'camp']) {
      const { perTown } = LAIR_RULES[kind], count = lairs.filter(({ outpost }) => outpost === kind).length;
      assert.ok(Math.abs(count - towns.length * perTown) < towns.length * 0.3, `${count} of ${kind}`);
    }
    for (const lair of lairs) {
      const { distance, apart, roads } = LAIR_RULES[lair.outpost], { reach } = LAIR[lair.outpost];
      assert.ok(towns.every((other) => metres(lair, other) >= settlementProfile(other).reach + reach + distance[0] - 1));
      assert.ok(lairs.every((other) => other === lair || metres(lair, other) >= Math.min(apart, LAIR_RULES[other.outpost].apart)));
      assert.ok(Math.abs(lair.cellX * TILE - ROAD_X) > reach + roads - 1);
      assert.ok(lair.population === 0 && !lair.citadel && !towns.some(({ id }) => id === lair.id));
    }
    assert.equal(new Set(lairs.map(({ id }) => id)).size, lairs.length);
    assert.deepEqual(lairs, placeLairs(world({ worldSeed }), LAIR_RULES), 'the same every time');
  }
  assert.deepEqual(placeLairs(world({ isBuildable: () => false }), LAIR_RULES), []);
  assert.deepEqual(placeLairs(world({ sampleGround: (x) => x * 5 }), LAIR_RULES), []);
});

test('lairs: a mistake in the rules is named', () => {
  const { lairs } = yaml.load(readFileSync('config/region-peoples.yaml', 'utf8'));
  assert.deepEqual(lairsOf(lairs), LAIR_RULES);
  assert.throws(() => lairsOf({ ...lairs, den: { ...lairs.den, perTown: 2 } }), /lairs.den.perTown/);
  assert.throws(() => lairsOf({ ...lairs, camp: { ...lairs.camp, distance: [9, 2] } }), /lairs.camp.distance/);
});

const planOf = (outpost, worldSeed, change = {}) => planSettlement({ settlement: { ...town(3_000_001, 10, 20), name: '', population: 0, citadel: false, outpost }, worldSeed, sampleHeight: (x, z) => hills(x, z) / 2, ...change });

test('a den is one cave; a camp has a fire, tents and a fence with a way in, and all keep clear of one another', () => {
  for (let worldSeed = 1; worldSeed <= 40; worldSeed += 1) for (const outpost of ['den', 'camp']) {
    const { buildings, props, streets, profile } = planOf(outpost, worldSeed), count = (wanted) => buildings.filter(({ kind }) => kind === wanted).length;
    assert.equal(streets.length, 0);
    if (outpost === 'den') assert.deepEqual(buildings.map(({ kind }) => kind), [BEAST_DEN]);
    else assert.ok(count('campFire') === 1 && count('banditTent') >= 2 && count('stakeFence') >= 5, `seed ${worldSeed}: ${JSON.stringify(buildings.map(({ kind }) => kind))}`);
    assert.ok(props.length > 0);
    const boxes = buildings.map(({ x, z, width, depth, yaw }) => rect(x, z, width, depth, yaw));
    boxes.forEach((box, index) => {
      assert.ok(Math.hypot(box.x, box.z) + box.radius < LAIR[outpost].reach);
      for (const other of boxes.slice(index + 1)) assert.ok(!rectsOverlap(box, other, 0));
      const { kind, variant } = buildings[index];
      for (const strip of SettlementOccupancy.before(box, buildingOpeningZones(profile.style.key, kind, variant))) assert.ok(boxes.every((other) => other === box || !rectsOverlap(strip, other, 0)), `${kind} is shut`);
    });
  }
});

test('lair meshes are sound, stay on their plot and cost little far off', () => {
  for (const kind of KINDS) for (let variant = 0; variant < LAIRS[kind].variants; variant += 1) {
    const { data: { near, far } } = buildSettlementMeshData(SETTLEMENT_STYLES[0], kind, variant), [width, depth] = buildingEntry(kind, variant).footprint;
    const triangles = (parts) => parts.reduce((sum, { index }) => sum + index.length / 3, 0);
    for (const { attributes: { position, normal }, index } of [...near, ...far]) {
      assert.ok(position.array.every(Number.isFinite) && index.every((at) => at < position.array.length / 3));
      for (let at = 0; at < position.array.length; at += 3) {
        assert.ok(Math.abs(position.array[at]) < width / 2 + 0.35 && Math.abs(position.array[at + 2]) < depth / 2 + 0.35, `${kind} ${variant} leaves its plot`);
        assert.ok(Math.abs(Math.hypot(...normal.array.slice(at, at + 3)) - 1) < 1e-3, kind);
      }
    }
    assert.ok(triangles(near) < 7000 && triangles(far) <= 1200, `${kind}: ${triangles(near)}, ${triangles(far)}`);
    const { indices } = settlementSkylineArrays({ buildings: [{ kind, variant, x: 0, z: 0, yaw: 0.4, pad: 3, width, depth }], props: [] }, SETTLEMENT_STYLES[0]);
    assert.ok(indices.length > 0 && indices.length / 3 < 80, kind);
  }
});

/** Whether a walker 0.35 m round and 1.8 m tall may stand at a point of a piece, in its footprint's frame. */
const free = (solids, x, z) => solids.every(({ x: cx, z: cz, y, yaw, width, depth, height }) => {
  const dx = x - cx, dz = z - cz, sin = Math.sin(yaw), cos = Math.cos(yaw);
  return y > 1.8 || y + height < 0.35 || Math.hypot(Math.max(0, Math.abs(dx * cos - dz * sin) - width / 2), Math.max(0, Math.abs(dx * sin + dz * cos) - depth / 2)) > 0.35;
});

test('one walks into a den by its mouth and nowhere else', () => {
  for (let variant = 0; variant < LAIRS[BEAST_DEN].variants; variant += 1) {
    const solids = formedSolids(BEAST_DEN, variant), { chamber, entrance, footprint: [wide, deep] } = denForm(variant), start = [0, deep / 2 + 0.5], key = (x, z) => `${Math.round(x * 4)}|${Math.round(z * 4)}`;
    assert.ok(solids.length < 160, `${solids.length} solids`);
    for (let t = 0; t <= 1; t += 0.05) assert.ok(free(solids, -chamber.x * t, start[1] + (chamber.z - start[1]) * t), `den ${variant} is shut at ${t}`);
    // Filled from the chamber, only the way in lets one out.
    const queue = [[-chamber.x, chamber.z]], seen = new Set([key(...queue[0])]);
    for (const [x, z] of queue) {
      if (z > entrance.z - 1 || Math.abs(x) > wide / 2 || z < -deep / 2) { assert.ok(z > entrance.z - 1 && Math.abs(x) < entrance.width * 1.2, `den ${variant} has a hole at ${x}, ${z}`); continue; }
      for (const [dx, dz] of [[0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25]]) if (!seen.has(key(x + dx, z + dz)) && free(solids, x + dx, z + dz)) { seen.add(key(x + dx, z + dz)); queue.push([x + dx, z + dz]); }
    }
  }
});

test('a camp is kept by a band of the country with a chief, and lets nobody near', () => {
  const wardrobe = new Wardrobe(yaml.load(readFileSync('config/mock-people.yaml', 'utf8'))), { band: [least, most] } = wardrobe.bandits, races = new Set();
  for (let id = 3_000_001; id < 3_000_040; id += 1) {
    const settlement = { ...town(id, 10, 20, { stateName: 'Grukmar' }), outpost: 'camp', population: 0 }, spots = gatheringSpots(settlement, planOf('camp', id), TILE);
    assert.ok(spots.length >= 6);
    const band = banditBand(settlement, { tileSize: TILE, worldSeed: 5, spots, wardrobe });
    assert.ok(band.length >= least && band.length <= most);
    assert.equal(band.filter(({ trade }) => trade === wardrobe.bandits.chief.outfit).length, 1);
    for (const { race, trade, seed, hostile } of band) { assert.ok(wardrobe.look({ race, trade, seed }) && hostile.leash > hostile.notice); races.add(race); }
    assert.deepEqual(banditBand(settlement, { tileSize: TILE, worldSeed: 5, spots, wardrobe: null }), []);
  }
  assert.ok(races.size > 1);
});

test('bandits come at a stranger, hurt them, can be slain, and stay dead when the camp is asked for again', async () => {
  const vitals = new PlayerVitals(), blows = [], combat = new Combat({ config: yaml.load(readFileSync('config/combat.yaml', 'utf8')), vitals, level: 'normal', onPlayerHurt: (blow) => blows.push(blow) });
  const terrainView = { getCanonicalHeight: () => 0, getCanonicalWater: () => null, floatingOrigin: { toRender: (x, z) => ({ x: x - 100, z }) } };
  const npcs = new NpcSystem({ scene: new Group(), terrainView, combat, assets: { dispose() {} }, people: { open: async () => ({ parts, wardrobe: clothes }) }, farAnimationLod: false, sharedClips: false, animationTelemetry: false });
  const settlement = { ...town(3_000_001, 0, 0), outpost: 'camp', population: 0 }, band = banditBand(settlement, { tileSize: TILE, worldSeed: 5, spots: null, wardrobe: clothes });
  combat.foes = () => npcs.foes();
  for (let round = 0; round < band.length; round += 1) { npcs.setManifest(band); await waitFor(() => npcs.entries.size >= round + 1, { label: 'bandit to arrive' }); }
  assert.equal(npcs.entries.size, band.length);
  const run = (seconds, stranger) => { for (let at = 0; at < seconds; at += 1 / 30) { npcs.update(1 / 30, null, stranger); combat.update(1 / 30); } };
  run(12, { x: 8, y: 0, z: 0 });
  assert.ok(blows.some(({ by }) => by === 'Bandit') && vitals.levels.life < 0.9);
  // A burst where the band stands: spells and bodies are both in render space.
  const spot = { x: -92, y: 0, z: 0 }, context = { origin: spot, target: spot, caster: spot, direction: { x: 0, y: 0, z: 1 }, forward: { x: 0, y: 0, z: 1 }, right: { x: 1, y: 0, z: 0 } };
  for (let round = 0; round < 8; round += 1) combat.cast('grimoire', 'blight', context);
  run(2, null);
  const slain = [...npcs.entries.values()].filter(({ vigour }) => vigour.slain).map(({ record }) => record.id);
  assert.ok(slain.length > 0 && vitals.xp.total > 0);
  run(combat.config.foes.lies + 3, null);
  npcs.setManifest(band);
  await waitFor(() => slain.every((id) => !npcs.entries.has(id)), { label: 'slain bandits to stay gone' });
  npcs.dispose();
});
