import assert from 'node:assert/strict';
import test from 'node:test';
import { SettlementCollisionProvider } from '../src/editor/collision/providers/SettlementCollisionProvider.js';
import { residentManifest } from '../src/editor/actors/ResidentManifest.js';
import { surfaceTown } from '../src/editor/performance/qa/SettlementApproachFixture.js';
import { buildingEntry } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { rect, rectContains, rectsOverlap } from '../src/editor/world/settlements/SettlementGeometry.js';
import { gatheringSpots } from '../src/editor/world/settlements/SettlementGathering.js';
import { gradeSettlementIndex, indexPlan } from '../src/editor/world/settlements/SettlementPlanIndex.js';
import { planSettlement } from '../src/editor/world/settlements/SettlementPlanner.js';
import { settlementPlacements } from '../src/editor/world/settlements/view/SettlementPlacements.js';
import { wardrobe } from './helpers/people.js';

const town = { id: 6, name: 'Metasadhell', culture: 8, stateName: "Umbra'kor", population: 36, capital: true, walls: true, citadel: true, port: true, cellX: 40, cellZ: 50 };
const plan = (options = {}) => planSettlement({ settlement: town, worldSeed: 7, ...options });
const box = ({ x, z, width, depth, yaw }) => rect(x, z, width, depth, yaw);

test('a town below the ground shows one gate and nothing to live in', () => {
  const { buildings, fields, approaches, streets, profile } = plan();
  assert.deepEqual(buildings.map(({ assetId }) => assetId), ['umbrakor/depth-warden-gate']);
  assert.deepEqual([fields, approaches], [[], []]);
  assert.equal(streets.length, 1);
  assert.ok(profile.reach < 50);
});

test('the performance workload keeps its town above the ground', () => {
  const settlements = [{ ...town, id: 17 }, { ...town, id: 18 }];
  surfaceTown({ world: { baseTerrain: { settlements } } }, 18);
  const [below, above] = settlements.map((settlement) => planSettlement({ settlement, worldSeed: 7 }));
  assert.equal(below.buildings.length, 1);
  assert.ok(above.buildings.length > 500);
});

test('the gate faces its court with the rock at its back and its way in clear', () => {
  for (let worldSeed = 1; worldSeed <= 40; worldSeed += 1) {
    const { buildings: [gate], rocks, props, squares: [court] } = plan({ worldSeed });
    // Its front, (sin yaw, cos yaw), points at the middle of the court.
    const toCourt = Math.atan2(court.x - gate.x, court.z - gate.z);
    assert.ok(Math.cos(toCourt - gate.yaw) > 0.999);
    const way = rect((gate.x + court.x) / 2, (gate.z + court.z) / 2, 3, Math.hypot(gate.x, gate.z), gate.yaw);
    for (const rock of rocks) assert.ok(!rectsOverlap(way, box(rock)), `seed ${worldSeed}`);
    for (const prop of props) assert.ok(!rectContains(way, prop.x, prop.z), `seed ${worldSeed}: ${prop.kind}`);
    const solid = props.filter(({ kind }) => !['crag', 'spur', 'outcrop', 'boulder'].includes(kind))
      .map(({ kind, x, z, yaw }) => rect(x, z, ...buildingEntry(kind, 0).footprint, yaw));
    for (const [index, thing] of solid.entries()) {
      for (const other of [box(gate), ...rocks.map(box), ...solid.slice(index + 1)]) assert.ok(!rectsOverlap(thing, other), `seed ${worldSeed}`);
    }
    const behind = [gate.x - Math.sin(gate.yaw) * 9, gate.z - Math.cos(gate.yaw) * 9];
    assert.ok(rocks.some((rock) => rectContains(box(rock), ...behind)));
  }
});

test('the gate is set where the ground climbs, away from the roads and off the water', () => {
  const uphill = (angle) => plan({ sampleHeight: (x, z) => 100 + (x * Math.sin(angle) + z * Math.cos(angle)) * 0.4 }).buildings[0];
  for (const angle of [0, 1, 2.5, 4]) {
    const { x, z } = uphill(angle);
    assert.ok(Math.cos(Math.atan2(x, z) - angle) > 0.95);
  }
  const road = plan({ routeBearings: [0], sampleHeight: (x, z) => 100 + z * 0.4 }).buildings[0];
  assert.ok(Math.abs(Math.atan2(road.x, road.z)) > 0.7);
  const shore = plan({ isBuildable: (x) => x < 3, sampleHeight: (x) => 100 + x }).buildings[0];
  assert.ok(shore.x < 0);
});

test('whatever the map, nothing stands in water or in a road', () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const turn = seed * 0.7, shore = 9 + seed % 14;
    const isBuildable = (x, z) => x * Math.sin(turn) + z * Math.cos(turn) < shore;
    const routeBearings = [turn + 2, turn + 3.6];
    const { buildings: [gate], props, rocks } = plan({ worldSeed: seed, isBuildable, routeBearings });
    for (const { x, z } of [gate, ...props]) assert.ok(isBuildable(x, z), `seed ${seed}`);
    for (const road of routeBearings) {
      const lane = rect(Math.sin(road) * 21, Math.cos(road) * 21, 5, 42, road);
      for (const solid of [gate, ...rocks]) assert.ok(!rectsOverlap(lane, box(solid)), `seed ${seed}`);
    }
  }
});

test('a walker gets from the court into the arch, and no further', () => {
  const at = plan(), [gate] = at.buildings;
  const provider = new SettlementCollisionProvider({ terrainView: { worldStore: { tileSize: 2 } }, chunkWorldSize: 64 });
  const solids = provider.solidsOf({ settlement: town }, at, 2, { sampleGround: () => 12 });
  const blocked = (out) => {
    const x = town.cellX * 2 + gate.x + Math.sin(gate.yaw) * out, z = -(town.cellZ * 2 + gate.z + Math.cos(gate.yaw) * out);
    const body = rect(x, z, 0.8, 0.8, 0);
    return solids.filter(({ y, height }) => y < gate.pad + 1.8 && y + height > gate.pad + 0.3)
      .some((solid) => rectsOverlap(body, rect(solid.x, solid.z, solid.width, solid.depth, Math.PI - solid.yaw)));
  };
  for (let out = Math.hypot(gate.x, gate.z); out >= 0; out -= 0.5) assert.ok(!blocked(out), `${out} m from the gate`);
  assert.ok(blocked(-9));
});

test('rock is sunk into a slope, drawn as far as the gate, and keeps the ground its own', () => {
  const sampleHeight = (x, z) => 100 + z * 0.5;
  const sloped = plan({ sampleHeight });
  const crags = sloped.props.filter(({ kind }) => kind === 'crag' || kind === 'spur');
  // The foot of every stone on the ground is at or under the lowest ground it covers.
  const standing = crags.filter(({ x, z }) => sloped.rocks.some((rock) => rock.x === x && rock.z === z));
  assert.ok(standing.length >= 8);
  assert.ok(standing.every(({ sink }) => sink > 0) && standing.filter(({ sink }) => sink > 1.5).length >= 8);
  const placements = settlementPlacements(town, sloped, 2, sampleHeight);
  const drawn = placements.filter(({ kind }) => kind === 'crag');
  assert.ok(drawn.every(({ small }) => !small));
  const [first] = crags.filter(({ kind }) => kind === 'crag');
  assert.equal(drawn[0].y, sampleHeight(first.x, first.z) - first.sink);

  const index = indexPlan(sloped), rock = sloped.rocks.at(-1);
  assert.ok(index.grid.near(rock.x, rock.z, 0).some((item) => item.box && rectContains(item.box, rock.x, rock.z)));
  assert.equal(gradeSettlementIndex(index, rock.x, rock.z, 123), 123);
});

test('only the guard stands at the gate', () => {
  const at = plan(), settings = { maxPerSettlement: 30, wanderRadius: 5 };
  const options = { tileSize: 2, worldSeed: 7, settings, spots: gatheringSpots(town, at, 2), wardens: at.profile.wardens };
  const guards = residentManifest(town, { ...options, wardrobe });
  assert.ok(guards.length > 0 && guards.length <= 4 && guards.every(({ role }) => role === 'defense'));
  const person = (id, sector) => ({ id, name: id, family: '', role: 'worker', profession: 'x', workplace: { name: 'x', sector } });
  const named = { residents: [person('farmer', 'agriculture'), person('watchman', 'security')] };
  assert.deepEqual(residentManifest(town, { ...options, named, wardrobe }).map(({ id }) => id), ['watchman']);
  assert.ok(residentManifest(town, { ...options, named: { residents: [person('farmer', 'agriculture')] }, wardrobe }).every(({ role }) => role === 'defense'));
});
