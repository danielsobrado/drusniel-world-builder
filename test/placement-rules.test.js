import assert from 'node:assert/strict';
import test from 'node:test';
import { fingerprintBaseTerrain } from '../src/cache/TerrainPageRecipe.js';
import { createAzgaarBiomeDefinitions } from '../src/editor/AzgaarBiomeCatalog.js';
import { createMacroAtlasPayload } from '../src/editor/import/AzgaarMacroWorldSource.js';
import { buildCoastStones } from '../src/editor/stylized/coastStones.js';
import { createPathClearanceField } from '../src/editor/stylized/TreeManifestStore.js';
import { BogPools } from '../src/editor/water/BogPools.js';
import { resolveWaterDomainConfig } from '../src/editor/water/WaterConfig.js';
import { generatePreparedPlacementChunk } from '../src/editor/world/PreparedPlacementChunk.js';
import { TrailGrading } from '../src/editor/world/TrailGrading.js';
import { createWorldGenerator } from '../src/editor/world/WorldGeneratorFactory.js';
import { rect, rectCorners, rectsOverlap } from '../src/editor/world/settlements/SettlementGeometry.js';
import { SettlementField } from '../src/editor/world/settlements/SettlementField.js';
import { SettlementOccupancy } from '../src/editor/world/settlements/SettlementOccupancy.js';
import { planSettlement } from '../src/editor/world/settlements/SettlementPlanner.js';
import { settlementRegistryKey } from '../src/editor/world/settlements/SettlementRegistry.js';
import { sourceSettlementRegistry } from '../src/editor/world/settlements/SourceSettlementRegistry.js';
import { roadStreet, roadsOut } from '../src/editor/world/settlements/SettlementRoads.js';

const town = { id: 9, name: 'Crossing', culture: 3, population: 9, walls: true, cellX: 500, cellZ: 500 };
/** A road bending through town from the west to the north-east, and one that only passes by. */
const through = { kind: 'road', width: 6, points: Array.from({ length: 301 }, (_, i) => [-900 + i * 6, 8 + 60 * Math.sin((i - 150) / 25) + Math.max(0, i - 150) * 3]) };
const passing = { kind: 'road', width: 3, points: Array.from({ length: 301 }, (_, i) => [-900 + i * 6, -290]) };
const roadPieces = ({ points, width }) => points.slice(1).map(([x, z], i) => {
  const [px, pz] = points[i];
  return rect((x + px) / 2, (z + pz) / 2, width, Math.hypot(x - px, z - pz), Math.atan2(x - px, z - pz));
});

test('a town is built round the roads of the map', () => {
  const { buildings, fields, streets, profile } = planSettlement({ settlement: town, worldSeed: 3, roads: [through, passing] });
  const road = [through, passing].flatMap(roadPieces);
  const standing = [...buildings.filter(({ kind }) => kind !== 'gatehouse'), ...fields];
  assert.ok(standing.length > 100);
  for (const { kind, x, z, width, depth, yaw } of standing) {
    assert.ok(!road.some((piece) => rectsOverlap(piece, rect(x, z, width * 0.95, depth * 0.95, yaw))), `${kind ?? 'field'} at ${x}, ${z}`);
  }
  const mains = streets.filter(({ kind }) => kind === 'main');
  const onRoad = mains.filter(({ points }) => points.slice(1).every(([x, z]) => through.points.some(([rx, rz]) => Math.hypot(x - rx, z - rz) < 0.01)));
  assert.ok(onRoad.length >= 2, 'both ways out are the road itself');
  assert.ok(buildings.filter(({ kind }) => kind === 'tower').length > 20, 'towers stand in the wall’s own line');
  // Each way the road goes through the wall, there is a gate on it.
  const gates = buildings.filter(({ kind }) => kind === 'gatehouse');
  for (const gate of gates.slice(0, 2)) assert.ok(through.points.some(([x, z]) => Math.hypot(x - gate.x, z - gate.z) < 12), `${gate.x}, ${gate.z} of ${profile.radius}`);
});

test('a road that serves a town leaves it both ways; one that passes by is no street of it', () => {
  const ways = roadsOut([through, passing], 400);
  assert.equal(ways.length, 2);
  assert.ok(Math.abs(Math.atan2(Math.sin(ways[0].bearing - ways[1].bearing), Math.cos(ways[0].bearing - ways[1].bearing))) > 1.5);
  const street = roadStreet(ways[0], 20, 150, () => true);
  assert.ok(Math.abs(Math.hypot(...street[0]) - 20) < 1e-9 && street.every(([x, z]) => Math.hypot(x, z) <= 150));
  const stopped = roadStreet(ways[0], 20, 150, (x, z) => Math.hypot(x, z) < 80);
  assert.ok(stopped.length < street.length && stopped.every(([x, z]) => Math.hypot(x, z) < 80));
});

test('a road stays open even for what may stand in a street or a square', () => {
  const occupancy = new SettlementOccupancy({ streets: [], squares: [{ x: 0, z: 0, radius: 30 }], roads: [{ width: 4, points: [[-40, 0], [40, 0]] }], isBuildable: () => true, sampleHeight: () => 0 });
  const options = { ignoreStreets: true, ignoreSquares: true, clearance: 0 };
  assert.equal(occupancy.conflict(rect(5, 1, 2, 2, 0.4), options), 'road');
  assert.equal(occupancy.conflict(rect(5, 6, 2, 2, 0.4), options), null);
  assert.equal(occupancy.conflict(rect(5, 1, 2, 2, 0.4), { ...options, ignoreRoads: true }), null);
});

test('a stream between two dry corners, or ground past the town’s own, refuses a footprint', () => {
  const stream = new SettlementOccupancy({ streets: [], isBuildable: (x) => Math.abs(x - 4) > 1.1, sampleHeight: () => 0 });
  assert.equal(stream.conflict(rect(0, 0, 20, 6, 0)), 'water');
  assert.equal(stream.conflict(rect(-8, 0, 20, 6, 0)), null);
  const bounded = new SettlementOccupancy({ streets: [], isBuildable: () => true, sampleHeight: () => 0, within: 50 });
  assert.equal(bounded.conflict(rect(0, 45, 6, 6, 0)), null);
  assert.equal(bounded.conflict(rect(0, 49, 6, 6, 0)), 'beyond');
});

test('fields and their fences lie in the ground a town drains and keeps clear', () => {
  const things = [...plan.fields, ...plan.props.filter(({ kind }) => kind === 'fence').map((fence) => ({ ...fence, width: 4, depth: 0 }))];
  assert.ok(plan.fields.length > 0 && things.length > plan.fields.length);
  for (const { x, z, width, depth, yaw } of things) for (const [px, pz] of rectCorners(rect(x, z, width, depth, yaw))) {
    assert.equal(field.settledShare(entry.settlement.cellX + px / 2, entry.settlement.cellZ + pz / 2), 1);
  }
});

test('the paths near a point are the ones the ground is graded to', () => {
  const source = { physical: { widthMeters: 2000 }, bounds: { minCellX: 0, minCellZ: 0, widthCells: 1000, heightCells: 1000 }, atlas: { width: 100, height: 100 },
    routes: [{ group: 'roads', points: [[10, 50], [40, 52], [90, 48]] }, { group: 'trails', points: [[50, 5], [50, 95]] }] };
  const grading = new TrailGrading({ source, sampleTerrainHeight: () => 5, grading: { roadWidthMeters: 6, trailWidthMeters: 3, maxGrade: 0.14, stepMeters: 8, arcMeters: 1024, maxCutMeters: 10, maxFillMeters: 4, shoulderMeters: 3, bankSlope: 1.4 } });
  const tracks = grading.tracksNear(500, 500, 60);
  assert.deepEqual(tracks.map(({ width }) => width), [6, 3]);
  for (const { points } of tracks) {
    assert.ok(points.length > 15);
    for (const [i, { x, z }] of points.entries()) {
      assert.ok(grading.pathCover(x, z) > 0.99);
      if (i) assert.ok(Math.hypot(x - points[i - 1].x, z - points[i - 1].z) * 2 <= 6.01);
    }
  }
  assert.deepEqual(grading.tracksNear(100, 900, 20), []);
});

const field = new SettlementField({ settlements: [{ ...town, population: 3, walls: false }], tileSize: 2, worldSeed: 3, sampleGround: () => 12, isBuildable: () => true });
const [entry] = field.entries;
const plan = field.ensurePlan(entry).plan;
const cellOf = ({ x, z }) => [Math.floor(entry.settlement.cellX + x / 2), Math.floor(entry.settlement.cellZ + z / 2)];
const PATH = 13;

test('nothing wild grows in a town’s fields, fences or furniture, in the worker and on the main thread alike', () => {
  const generator = { sampleTile: () => 4, sampleHeight: () => 12, keepsClear: (x, z) => field.occupied(x + 0.5, z + 0.5) };
  const things = [...plan.fields, ...plan.props.filter(({ kind }) => kind === 'fence' || kind === 'well')];
  assert.ok(plan.fields.length > 0 && things.length > 20);
  const terrainView = { worldStore: { tileSize: 2, chunkSize: 64, revision: 0, generator }, tileMap: { get: () => 4 } };
  const clearance = createPathClearanceField(terrainView, { path: { tileId: PATH, clearCells: 3 } });
  for (const thing of things) {
    const [cellX, cellZ] = cellOf(thing);
    assert.ok(clearance.blocks((cellX + 0.5) * 2, -(cellZ + 0.5) * 2), thing.kind ?? 'field');
  }
  const [cellX, cellZ] = cellOf(plan.fields[0]), chunk = [Math.floor(cellX / 64), Math.floor(cellZ / 64)];
  const prepare = (keepsClear) => generatePreparedPlacementChunk({ chunkX: chunk[0], chunkZ: chunk[1], chunkSize: 64,
    placementSamplingConfig: { targets: [{ label: 'path', maxCells: 3, targetTileId: PATH, keepsClear }] } }, generator).fields.path;
  const at = ({ size, margin, originX, originZ, distances }) => distances[(cellZ - originZ + margin) * size + cellX - originX + margin];
  assert.equal(at(prepare(true)), 0);
  assert.ok(at(prepare(false)) > 3);
});

test('beach stones keep off the roads too', () => {
  const options = { chunkX: 0, chunkZ: 0, chunkSize: 64, tileSize: 2, seaLevel: 0, heightAt: () => 0.4, prototypeIndexForRoll: () => 0, radiusForScale: (scale) => scale };
  const all = buildCoastStones(options), half = buildCoastStones({ ...options, blocked: (x) => x < 64 });
  assert.ok(all.some(({ x }) => x < 64) && half.length > 0 && half.every(({ x }) => x >= 64));
});

test('bog pools end where a town drains its ground', () => {
  const { bog } = resolveWaterDomainConfig({ bog: { enabled: true } }), tile = bog.tileIds[0];
  const pools = (drainedAt) => new BogPools({ seed: 7, config: bog, cellSizeMeters: 2, sampleBaseHeight: () => 10, sampleBaseTile: () => tile, drainedAt });
  const wild = pools(), drained = pools((x) => (x < 0 ? 1 : 0));
  assert.equal(wild.weight(-40, 10), 1);
  assert.equal(drained.weight(-40, 10), 0);
  assert.equal(drained.shapeHeight(-40, 10, 10), 10);
  assert.equal(drained.weight(40, 10), 1);
});

test('a town’s drained ground holds all of it and fades at its edge without planning it', () => {
  const unplanned = new SettlementField({ settlements: [town], tileSize: 2, worldSeed: 3, sampleGround: () => 12, isBuildable: () => true });
  const { reachCells, settlement } = unplanned.entries[0], share = (cells) => unplanned.settledShare(settlement.cellX + cells, settlement.cellZ);
  assert.equal(share(0), 1);
  assert.equal(share(reachCells + 1), 0);
  assert.ok(share(reachCells - 3) > 0 && share(reachCells - 3) < 1);
  assert.equal(unplanned.entries[0].plan, undefined);
  for (const { x, z, width, depth, yaw } of plan.buildings) for (const [px, pz] of rectCorners(rect(x, z, width, depth, yaw))) {
    assert.equal(field.settledShare(entry.settlement.cellX + px / 2, entry.settlement.cellZ + pz / 2), 1);
  }
});

test('ground stored under towns is not reused once towns are planned otherwise', async () => {
  const world = { kind: 'azgaar', version: 1 };
  const [bare, empty, settled] = await Promise.all([world, { ...world, settlements: [] }, { ...world, settlements: [town] }].map(fingerprintBaseTerrain));
  assert.equal(bare, empty);
  assert.notEqual(bare, settled);
});

test('an imported map keeps its towns out of the lakes, just where the running world puts them', () => {
  const side = 16, metres = 8192, cells = metres / 2, flat = (value) => new Uint8Array(side * side).fill(value);
  const source = {
    kind: 'azgaar-macro-v1', version: 1, source: { mapId: 'lakes', seed: 'abc' },
    atlas: { width: side, height: side, ...createMacroAtlasPayload({ heights: flat(40), biomes: flat(4), features: new Uint16Array(side * side).fill(1) }) },
    physical: { widthMeters: metres, heightMeters: metres, distanceScale: 1, distanceUnit: 'km' },
    bounds: { minCellX: -cells / 2, minCellZ: -cells / 2, widthCells: cells, heightCells: cells },
    oceanTransitionCells: 4, terrain: { minHeight: -16, maxHeight: 48, seaLevel: -1.5 }, biomes: createAzgaarBiomeDefinitions(), rivers: [],
    lakes: [{ id: 1, name: 'Mere', height: 40, outline: [[7, 7], [9, 7], [9, 9], [7, 9]] }],
    settlements: [{ id: 1, name: 'Drowned', cellX: 0, cellZ: 0, population: 0.3 }, { id: 2, name: 'Dry', cellX: 1200, cellZ: 1200, population: 0.3 }],
  };
  const metadata = { seed: 91, version: 1, heightScale: 12, seaLevel: -1.5 };
  const spots = ({ entries }) => entries.map(({ settlement: { id, cellX, cellZ } }) => [id, cellX, cellZ]);
  const registry = sourceSettlementRegistry(source, metadata), running = createWorldGenerator(metadata, source);
  assert.ok(running.lakeBodies.levelAt(0, 0) !== null, 'the first town’s own point is in the lake');
  assert.deepEqual(spots(registry), spots(running.ensureSettlementField()));
  for (const [id, x, z] of spots(registry)) assert.equal(running.lakeBodies.levelAt(x, z), null, `town ${id}`);
  assert.deepEqual(spots(registry).find(([id]) => id === 2), [2, 1200, 1200], 'a town on dry land stays where it is');
  assert.notEqual(settlementRegistryKey({ ...source, lakes: [] }, 91), registry.key, 'other lakes, other towns');
});
