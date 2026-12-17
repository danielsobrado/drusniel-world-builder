import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { CharacterMotor } from '../src/editor/collision/character/CharacterMotor.js';
import { SettlementCollisionProvider } from '../src/editor/collision/providers/SettlementCollisionProvider.js';
import { TerrainCollisionProvider } from '../src/editor/collision/providers/TerrainCollisionProvider.js';
import { SETTLEMENT_BUILDINGS, buildingDoor, buildingEntry } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { rect, rectsOverlap } from '../src/editor/world/settlements/SettlementGeometry.js';
import { planSettlement } from '../src/editor/world/settlements/SettlementPlanner.js';
import { SETTLEMENT_STYLES } from '../src/editor/world/settlements/SettlementProfile.js';
import { formedSolids } from '../src/editor/world/settlements/formed/FormedKinds.js';
import { GROWN_KINDS, isGrownKind } from '../src/editor/world/settlements/grown/GrownKinds.js';
import { CANOPY_HOME, HOME_BAYS, HOME_FURNITURE } from '../src/editor/world/settlements/grown/canopyHomeForm.js';
import { ROOT_WORKSHOP } from '../src/editor/world/settlements/grown/rootWorkshopForm.js';
import { buildSettlementMeshData } from '../src/editor/world/settlements/view/SettlementMeshData.js';
import { houseShell } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { settlementSkylineArrays } from '../src/editor/world/settlements/view/SettlementSkylineGeometry.js';

const config = { radius: 0.35, bodyHeight: 1.8, skinWidth: 0.03, maxSlopeDegrees: 50, maxSubstepDistance: 0.25, maxIterations: 6 };
const { player } = yaml.load(readFileSync('editor.config.yaml', 'utf8'));
const PAD = 20, CHUNK = 64;

/** One building alone on level ground, and the game's walker beside it. Places are in the building's mesh frame. */
function stand(kind, yaw = 0.7) {
  const [width, depth] = buildingEntry(kind, 0).footprint;
  const building = { kind, variant: 0, x: 6, z: -4, yaw, width, depth, pad: PAD, front: [0, 0] };
  const entry = { settlement: { id: 1, cellX: 0, cellZ: 0 } }, plan = { buildings: [building], props: [], foundationPlan: { plinths: [], steps: [] } };
  const field = { tileSize: 1, entriesNear: () => [{ entry }], ensurePlan: () => ({ plan }), sampleGround: () => PAD };
  const provider = new SettlementCollisionProvider({ terrainView: { worldStore: { generator: { ensureSettlementField: () => field } } }, chunkWorldSize: CHUNK });
  const colliders = [-1, 0].flatMap((x) => [-1, 0].flatMap((z) => provider.preparedChunkData(x, z).colliders));
  assert.equal(colliders.length, formedSolids(kind).length, 'every solid has an owner');
  const motor = new CharacterMotor({
    collisionRuntime: {
      checkMovementReadiness: () => ({ ready: true, missing: [], truncated: false }),
      querySweptCapsule: ({ out = [] }) => { out.length = 0; out.push(...colliders); return out; },
    },
    terrainProvider: new TerrainCollisionProvider({ getHeight: () => PAD, sampleDistance: config.radius }),
    config, stepHeight: player.stepHeight, groundSnapDistance: player.groundSnapDistance,
  });
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  // The mesh's +x is the footprint's −x, and the world's z is the plan's, reversed.
  const toWorld = ([x, z]) => ({ x: building.x - cos * x + sin * z, z: -(building.z + sin * x + cos * z) });
  let at = { ...toWorld([0, 12]), y: PAD };
  return {
    place: (spot, y = 0) => { at = { ...toWorld(spot), y: PAD + y }; },
    /** Walks straight at each spot in turn; returns how far it still is from the last one, and its height above the pad. */
    walk(...spots) {
      let short = 0;
      for (const spot of spots) {
        const goal = toWorld(spot);
        for (let step = 0; step < 200; step += 1) {
          const [dx, dz] = [goal.x - at.x, goal.z - at.z], left = Math.hypot(dx, dz);
          if (left < 0.05) break;
          const pace = Math.min(0.12, left) / left;
          const { position } = motor.move({ start: at, displacement: { x: dx * pace, z: dz * pace }, grounded: true });
          at = { x: position.x, y: position.y, z: position.z };
        }
        short = Math.hypot(goal.x - at.x, goal.z - at.z);
      }
      return { short, y: at.y - PAD };
    },
  };
}

const around = (angle, radius) => [Math.sin(angle) * radius, Math.cos(angle) * radius];
const { stair, landing, deck, room, entrance } = CANOPY_HOME;
const climb = [[entrance.x + 0.5, entrance.z - 0.2], ...Array.from({ length: 12 }, (_, index) => around(stair.foot + (stair.top - stair.foot) * index / 11, stair.radius))];
const gallery = (room.radius + deck.radius) / 2 + 0.02, door = HOME_BAYS.find(({ opening }) => opening === 'door').angle;

test('a walker climbs from the street to the room of a canopy home, and goes round it', () => {
  for (const yaw of [0, 0.7, 2.4, -1.9]) {
    const walker = stand('canopyHome', yaw);
    const top = walker.walk(...climb, around((stair.top + landing.to) / 2, stair.radius));
    assert.ok(top.short < 0.1 && Math.abs(top.y - deck.y) < 0.05, `stair: ${JSON.stringify(top)}`);
    const inside = walker.walk(around(door, gallery), around(door, room.radius - 0.8));
    assert.ok(inside.short < 0.1 && Math.abs(inside.y - deck.y) < 0.05, `room: ${JSON.stringify(inside)}`);
    const round = walker.walk(around(door, gallery), ...Array.from({ length: 24 }, (_, index) => around(door + Math.PI * 2 * (index + 1) / 24, gallery)));
    assert.ok(round.short < 0.1 && Math.abs(round.y - deck.y) < 0.05, `gallery: ${JSON.stringify(round)}`);
  }
});

test('the deck, the landing and the stair have rails all round', () => {
  const walker = stand('canopyHome');
  for (let index = 0; index < 40; index += 1) {
    const angle = Math.PI * 2 * index / 40, out = angle > Math.PI ? angle - Math.PI * 2 : angle;
    walker.place(around(angle, gallery), deck.y);
    // Beside the landing one may step out onto it, and no further.
    const { short, y } = walker.walk(around(angle, 9));
    assert.ok(short > 2 && y > deck.y * 0.1, `${out.toFixed(2)}: fell to ${y}`);
  }
  for (const share of [0.3, 0.6, 0.9]) {
    const angle = stair.foot + (stair.top - stair.foot) * share;
    for (const radius of [stair.radius + 3, stair.radius - 3]) {
      walker.place(around(angle, stair.radius), deck.y * (share + 0.05));
      const { short, y } = walker.walk(around(angle, radius));
      assert.ok(short > 1.5 && y > deck.y * share * 0.6, `stair at ${share}: ${JSON.stringify({ short, y })}`);
    }
  }
});

test('a walker enters the workshop from the street and reaches its bench and its fire', () => {
  const walker = stand('rootWorkshop'), { half, floor, hearth } = ROOT_WORKSHOP;
  const bench = walker.walk([ROOT_WORKSHOP.entrance.x, half.depth + 2], [ROOT_WORKSHOP.entrance.x, 0.5], [-1.3, -1.2]);
  assert.ok(bench.short < 0.1 && Math.abs(bench.y - floor) < 0.02, JSON.stringify(bench));
  const fire = walker.walk([0.3, -1], [hearth.x - 1.5, hearth.z + 0.2]);
  assert.ok(fire.short < 0.1, JSON.stringify(fire));
  assert.ok(walker.walk([hearth.x, hearth.z]).short > 0.6, 'the hearth is solid');
  walker.place([0, -1.2], floor);
  assert.ok(walker.walk([0, -6]).short > 2, 'the back wall is solid');
});

test('grown meshes are sound, alike at every distance, and cheaper far off', () => {
  const style = SETTLEMENT_STYLES[0];
  const extent = (parts) => parts.filter(({ slot }) => slot !== 'foliage').reduce((box, { attributes }) => {
    attributes.position.array.forEach((value, index) => { box[index % 3] = Math.min(box[index % 3], value); box[index % 3 + 3] = Math.max(box[index % 3 + 3], value); });
    return box;
  }, [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
  const triangles = (parts) => parts.reduce((sum, { index }) => sum + index.length / 3, 0);
  for (const kind of GROWN_KINDS) {
    const { data: { near, far } } = buildSettlementMeshData(style, kind, 0);
    for (const { slot, attributes, index } of [...near, ...far]) {
      const count = attributes.position.array.length / 3;
      for (const { array, itemSize } of Object.values(attributes)) assert.ok(array.length === count * itemSize && array.every(Number.isFinite), `${kind} ${slot}`);
      assert.ok(index.every((vertex) => vertex < count));
      const normals = attributes.normal.array;
      for (let at = 0; at < normals.length; at += 3) assert.ok(Math.abs(Math.hypot(normals[at], normals[at + 1], normals[at + 2]) - 1) < 1e-3, `${kind} ${slot}`);
    }
    assert.ok(triangles(near) < 60000 && triangles(far) < triangles(near) * 0.25, `${kind}: ${triangles(near)}, ${triangles(far)}`);
    assert.deepEqual(near.map(({ slot }) => slot).sort(), far.map(({ slot }) => slot).sort());
    const [fine, coarse] = [extent(near), extent(far)];
    fine.forEach((value, axis) => assert.ok(Math.abs(value - coarse[axis]) < 0.5, `${kind} axis ${axis}: ${value}, ${coarse[axis]}`));
    // Nothing but the crown reaches past the plot the planner keeps for it.
    const [width, depth] = buildingEntry(kind, 0).footprint;
    if (kind !== 'canopyHome') assert.ok(fine[0] > -width / 2 - 0.2 && fine[3] < width / 2 + 0.2 && fine[2] > -depth / 2 - 0.2 && fine[5] < depth / 2 + 0.2);
    assert.deepEqual(buildSettlementMeshData(style, kind, 0).data.near[0].attributes.position.array, near[0].attributes.position.array, 'the same every time');
  }
});

test('furniture in the canopy home stands between the trunk and the wall', () => {
  for (const { kind, x, z, yaw, size: [width, , depth] } of HOME_FURNITURE) {
    for (const [i, k] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const corner = [x + Math.cos(yaw) * i * width / 2 + Math.sin(yaw) * k * depth / 2, z - Math.sin(yaw) * i * width / 2 + Math.cos(yaw) * k * depth / 2];
      assert.ok(Math.hypot(...corner) < room.radius - room.thickness / 2 + 0.06, kind);
      assert.ok(Math.hypot(...corner) > CANOPY_HOME.trunk[4][1], kind);
    }
  }
});

const village = { id: 134, name: 'Sellean', culture: 1, stateName: 'Elenoria', population: 1.8, citadel: true, cellX: 40, cellZ: 50 };
const trial = yaml.load(readFileSync('config/region-peoples.yaml', 'utf8')).regions.elenoria.trial;

test('the trial town grows one of each, on its streets and clear of everything else', () => {
  assert.ok(trial.towns.includes(village.name));
  for (let worldSeed = 1; worldSeed <= 12; worldSeed += 1) {
    const { buildings, profile } = planSettlement({ settlement: village, worldSeed });
    const grown = buildings.filter(({ kind }) => isGrownKind(kind));
    assert.deepEqual(grown.map(({ kind }) => kind).sort(), [...trial.buildings].sort(), `seed ${worldSeed}`);
    for (const building of grown) {
      const plot = rect(building.x, building.z, building.width, building.depth, building.yaw);
      for (const other of buildings) if (other !== building) assert.ok(!rectsOverlap(plot, rect(other.x, other.z, other.width, other.depth, other.yaw)), `seed ${worldSeed}`);
      assert.deepEqual(building.door, buildingDoor(profile.style.key, building.kind, 0));
    }
  }
});

test('a grown building is open to the street, so it is never taken for a closed room', () => {
  // A house shell is what the streamed rooms and their indoor culling work from (InteriorRenderBudget).
  for (const kind of GROWN_KINDS) assert.equal(houseShell({ kind, variant: 0, door: buildingDoor('granite-slate', kind, 0) }), null);
});

test('no other town has them yet', () => {
  for (const settlement of [{ ...village, name: 'Lindra' }, { ...village, stateName: 'Lumeshire' }, { id: 4, population: 2, cellX: 0, cellZ: 0 }]) {
    assert.ok(!planSettlement({ settlement, worldSeed: 3 }).buildings.some(({ kind }) => isGrownKind(kind)), settlement.name);
  }
});

test('from far away a grown home is a trunk and a crown, not a house', () => {
  const colors = { stone: [0.5, 0.5, 0.5], roof: [0.3, 0.3, 0.3], walls: () => [0.8, 0.8, 0.8] };
  for (const kind of GROWN_KINDS) {
    const [width, depth] = SETTLEMENT_BUILDINGS[kind][0].footprint;
    const { positions, indices } = settlementSkylineArrays({ buildings: [{ kind, variant: 0, x: 0, z: 0, yaw: 0.4, width, depth, pad: PAD }] }, colors);
    const top = Math.max(...positions.filter((_, index) => index % 3 === 1)) - PAD;
    assert.ok(Math.abs(top - buildingEntry(kind, 0).height) < 1.2, `${kind} ${top}`);
    // Seen from outside: each face of the widest ring turns away from the middle.
    let outward = 0;
    for (let at = 0; at < indices.length; at += 3) {
      const [a, b, c] = [0, 1, 2].map((corner) => [0, 1, 2].map((axis) => positions[indices[at + corner] * 3 + axis]));
      const [u, v] = [b.map((value, axis) => value - a[axis]), c.map((value, axis) => value - a[axis])];
      const normal = [u[1] * v[2] - u[2] * v[1], 0, u[0] * v[1] - u[1] * v[0]];
      if (normal[0] * a[0] + normal[2] * a[2] >= 0) outward += 3;
    }
    assert.ok(outward / indices.length > 0.9, `${kind} ${outward / indices.length}`);
  }
});
