import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { BoxGeometry } from 'three/webgpu';
import { clearSpots } from '../scripts/lib/wall-spots.mjs';
import { checkPlanting, moduleText } from '../scripts/generate-town-planting.mjs';
import { SettlementOccupancy } from '../src/editor/world/settlements/SettlementOccupancy.js';
import { buildingOpeningZones, poolKey } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { rect, rectsOverlap } from '../src/editor/world/settlements/SettlementGeometry.js';
import { planSettlement } from '../src/editor/world/settlements/SettlementPlanner.js';
import { PLANTING_KINDS, growsIn } from '../src/editor/world/settlements/SettlementPlanting.js';
import { SETTLEMENT_WALL_SPOTS } from '../src/editor/world/settlements/SettlementWallSpots.generated.js';
import { TOWN_PLANTING } from '../src/editor/world/settlements/TownPlanting.generated.js';
import { biomeSampler } from '../src/editor/world/settlements/view/SettlementClimate.js';
import { settlementPlacements } from '../src/editor/world/settlements/view/SettlementPlacements.js';
import { createSettlementTrimParts } from '../src/editor/world/settlements/view/SettlementTrimMesh.js';

const TOWN = { id: 7, name: 'Hollin', cellX: 40, cellZ: 70, population: 4 };
const planned = planSettlement({ settlement: TOWN, worldSeed: 1234, routeBearings: [0.4, 2.3, 3.9, 5.2], isBuildable: () => true,
  sampleHeight: (x, z) => Math.sin(x * 0.01) * 2 + Math.cos(z * 0.013) * 2 });
const plants = planned.props.filter(({ kind }) => PLANTING_KINDS.includes(kind));
const sizeOf = ({ kind, variant }) => TOWN_PLANTING.plants[kind].sizes[variant];
const source = readFileSync('config/town-planting.yaml', 'utf8');

test('the compiled numbers are those of the file, which is checked', () => {
  assert.equal(readFileSync('src/editor/world/settlements/TownPlanting.generated.js', 'utf8').replaceAll('\r\n', '\n'), moduleText(source), 'run npm run generate:town-planting');
  const { planting } = yaml.load(source);
  for (const wrong of [{ form: 'moss' }, { buildings: [] }, { biomes: ['grass'] }, { lands: ['moon'] }, { share: 2 }, { most: 0 }, { sizes: [[1, 0]] }]) {
    assert.throws(() => checkPlanting({ ...planting, plants: { some: { ...planting.plants.wallBush, ...wrong } } }), /planting\.plants\.some\./);
  }
  for (const wrong of [{ plants: {} }, { clearance: -1 }, { spots: {} }]) assert.throws(() => checkPlanting({ ...planting, ...wrong }), /planting\./);
});

test('a town has both, and none before a door, a window or on a street', () => {
  for (const kind of PLANTING_KINDS) assert.ok(plants.some(plant => plant.kind === kind), `no ${kind}`);
  const strips = planned.buildings.flatMap(({ x, z, width, depth, yaw, kind, variant }) => SettlementOccupancy.before(rect(x, z, width, depth, yaw), buildingOpeningZones(planned.profile.style.key, kind, variant)));
  const ways = new SettlementOccupancy({ streets: planned.streets.filter(({ kind }) => kind !== 'walk'), isBuildable: () => true, sampleHeight: () => 0 });
  assert.ok(strips.length > 0);
  for (const plant of plants) {
    const [width, height] = sizeOf(plant), box = rect(plant.x, plant.z, width * 0.6, TOWN_PLANTING.vine.depth, plant.yaw);
    for (const strip of strips) assert.ok(height <= strip.sill || !rectsOverlap(box, strip, 0), `a ${plant.kind} before a ${strip.kind}`);
    assert.ok(!['street', 'road', 'square'].includes(ways.conflict(box, { streetClearance: 0, ground: false })), `a ${plant.kind} in a street`);
  }
});

test('every plant stands before a clear stretch of some house, and a vine is lower than it', () => {
  for (const plant of plants) {
    const near = planned.buildings.flatMap(({ x, z, yaw, kind, variant }) => {
      const spots = SETTLEMENT_WALL_SPOTS[poolKey(planned.profile.style.key, kind, variant)] ?? [], sin = Math.sin(yaw), cos = Math.cos(yaw);
      return spots.map(([sx, sz, , , top]) => [Math.hypot(x + cos * sx + sin * sz - plant.x, z - sin * sx + cos * sz - plant.z), top]);
    }).sort(([a], [b]) => a - b)[0];
    assert.ok(near[0] <= sizeOf(plant)[0] / 2 + 0.01, `a ${plant.kind} ${near[0].toFixed(2)} m from any wall`);
    assert.ok(plant.kind === 'wallBush' || sizeOf(plant)[1] < near[1], 'a vine higher than its wall');
  }
});

test('a clear stretch is flat from the ground, and ends under what stands out of the wall', () => {
  const settings = { halfWidth: 3, height: 4, cell: 0.1, width: 1, relief: 0.1, lowest: 0.9, apart: 1.5, most: 8 };
  const box = (width, height, depth, x, y, z) => ({ geometry: new BoxGeometry(width, height, depth).toNonIndexed().translate(x, y + height / 2, z) });
  const wall = box(5, 3, 4, 0, 0, 0), front = spots => spots.filter(([, , , nz]) => nz === 1);
  assert.deepEqual(new Set(front(clearSpots([[wall]], settings)).map(([, z, , , top]) => `${z} ${top}`)), new Set(['2 3']));
  const jetty = box(5, 1, 1, 0, 2, 2);
  assert.ok(front(clearSpots([[wall, jetty]], settings)).every(([, , , , top]) => top === 2));
  const chimney = box(1, 3, 1, 0, 0, 2);
  assert.ok(front(clearSpots([[wall], [wall, chimney]], settings)).every(([x]) => Math.abs(x) >= 0.95), 'a chimney of one design is kept clear in all');
});

test('a plant is drawn only where its biome is under it, and nothing else is left out', () => {
  const generator = { sampleBiome: cellX => (cellX < TOWN.cellX ? 4 : 1) }, biomeAt = biomeSampler(generator, TOWN, 2);
  const placed = grows => settlementPlacements(TOWN, planned, 2, () => 0, grows), isPlant = ({ kind }) => PLANTING_KINDS.includes(kind);
  const all = placed(), none = placed(() => false), border = placed((kind, x, z) => growsIn(kind, biomeAt(x, z)));
  assert.deepEqual(none, all.filter(placement => !isPlant(placement)));
  assert.equal(all.filter(isPlant).length, plants.length);
  assert.equal(border.filter(isPlant).length, plants.filter(({ x }) => x < 0).length, 'grass to the west, desert to the east');
  assert.ok(border.length > none.length && border.length < all.length);
  const own = land => biomeSampler({ sampleBiome: () => 77, tileDefinitionById: new Map([[77, { terrainClass: land }]]) }, TOWN, 2)(0, 0);
  assert.deepEqual(['forest', 'plains', 'desert'].map(land => growsIn('wallBush', own(land))), [true, true, false], 'biomes a map brings of its own go by their land');
  assert.equal(growsIn('wallBush', biomeSampler(null, TOWN, 2)(0, 0)), false);
});

test('the rules plant every sort of settlement, wherever and on whatever seed it stands', () => {
  const planted = new Set();
  for (const worldSeed of [3, 77, 4242]) for (const id of [5, 61, 900]) for (const extra of [{ population: 1 }, { population: 40, walls: true }, { outpost: 'ruin' }, { outpost: 'tower' }, { outpost: 'camp' }]) {
    const plan = planSettlement({ settlement: { id, name: 'Anywhere', cellX: id * 13, cellZ: id * 7, population: 1, ...extra }, worldSeed, routeBearings: [1, 4], sampleHeight: () => 0, isBuildable: () => true });
    const growing = plan.props.filter(({ kind }) => PLANTING_KINDS.includes(kind));
    if (growing.length) planted.add(extra.outpost ?? extra.population);
    assert.ok(!Object.hasOwn(plan, 'occupancy'), 'a plan is plain data');
    assert.ok(growing.every(({ x, z, yaw, variant, kind }) => [x, z, yaw].every(Number.isFinite) && sizeOf({ kind, variant })));
  }
  for (const sort of [1, 40, 'ruin', 'tower']) assert.ok(planted.has(sort), `nothing grows at ${sort}`);
});

test('every variant is a small mesh of its own size', () => {
  for (const [kind, { sizes }] of Object.entries(TOWN_PLANTING.plants)) {
    sizes.forEach(([width, height], variant) => {
      const [{ geometry }] = createSettlementTrimParts({ kind, variant, style: { style: 'granite' } });
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox;
      assert.ok(geometry.attributes.position.count / 3 <= 1500, `${kind} ${variant} has too many triangles`);
      assert.ok(max.y <= height + 0.25 && max.y > height * 0.7 && max.x - min.x < width * 1.6, `${kind} ${variant} is not the size it is planned at`);
      assert.ok(min.y > -0.3, `${kind} ${variant} is sunk in the ground`);
    });
  }
});
