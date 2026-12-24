import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { CharacterMotor } from '../src/editor/collision/character/CharacterMotor.js';
import { SettlementCollisionProvider } from '../src/editor/collision/providers/SettlementCollisionProvider.js';
import { TerrainCollisionProvider } from '../src/editor/collision/providers/TerrainCollisionProvider.js';
import { buildingDoor, buildingEntry } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { SETTLEMENT_STYLES } from '../src/editor/world/settlements/SettlementProfile.js';
import { planBuildingFoundations } from '../src/editor/world/settlements/view/SettlementFoundationGeometry.js';
import { houseShell } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';

const { player } = yaml.load(readFileSync('editor.config.yaml', 'utf8'));
const walker = { radius: 0.35, bodyHeight: 1.8, skinWidth: 0.03, maxSlopeDegrees: 50, maxSubstepDistance: 0.25, maxIterations: 6 };
const GROUND = 20, CHUNK = 64;

/** Walks from the street through the door of a house whose floor lies `raised` metres over level ground; metres still to go, and height over the floor. */
function enter(kind, raised, yaw) {
  const [width, depth] = buildingEntry(kind, 0).footprint;
  const building = { kind, variant: 0, x: 6, z: -4, yaw, width, depth, pad: GROUND + raised, front: [0, 0], door: buildingDoor(SETTLEMENT_STYLES[0].key, kind, 0) };
  const foundationPlan = planBuildingFoundations({ buildings: [building] }, () => GROUND);
  const entry = { settlement: { id: 1, cellX: 0, cellZ: 0 } }, plan = { buildings: [building], props: [], foundationPlan };
  const field = { tileSize: 1, entriesNear: () => [{ entry }], ensurePlan: () => ({ plan }), sampleGround: () => GROUND };
  const provider = new SettlementCollisionProvider({ terrainView: { worldStore: { generator: { ensureSettlementField: () => field } } }, chunkWorldSize: CHUNK });
  const colliders = [-1, 0].flatMap((x) => [-1, 0].flatMap((z) => provider.preparedChunkData(x, z).colliders));
  const motor = new CharacterMotor({
    collisionRuntime: {
      checkMovementReadiness: () => ({ ready: true, missing: [], truncated: false }),
      querySweptCapsule: ({ out = [] }) => { out.length = 0; out.push(...colliders); return out; },
    },
    terrainProvider: new TerrainCollisionProvider({ getHeight: () => GROUND, sampleDistance: walker.radius }),
    config: walker, stepHeight: player.stepHeight, groundSnapDistance: player.groundSnapDistance,
  });
  const world = (lx, lz) => ({ x: building.x + Math.cos(yaw) * lx + Math.sin(yaw) * lz, z: -(building.z - Math.sin(yaw) * lx + Math.cos(yaw) * lz) });
  const goal = world(building.door.x, houseShell(building).inner - 0.6);
  let at = { ...world(building.door.x, depth / 2 + 5), y: GROUND };
  for (let step = 0; step < 300; step += 1) {
    const dx = goal.x - at.x, dz = goal.z - at.z, left = Math.hypot(dx, dz);
    if (left < 0.05) break;
    const pace = Math.min(0.12, left) / left;
    const { position, supportHeight } = motor.move({ start: at, displacement: { x: dx * pace, z: dz * pace }, grounded: true });
    at = { x: position.x, y: supportHeight, z: position.z };
  }
  return { steps: foundationPlan.steps.length, short: Math.hypot(goal.x - at.x, goal.z - at.z), over: at.y - building.pad };
}

for (const kind of ['house', 'shop', 'farmhouse']) {
  test(`a raised ${kind} is entered by its own steps, however it is turned`, () => {
    for (const raised of [0.25, 0.5, 0.9]) for (const yaw of [0, 0.7, -2.1]) {
      const { steps, short, over } = enter(kind, raised, yaw);
      assert.ok(steps >= 1, 'it has steps');
      assert.ok(short < 0.1 && Math.abs(over) < 0.05, `${raised} m up, yaw ${yaw}: ${short.toFixed(2)} m short, ${over.toFixed(2)} m off its floor`);
    }
  });
}
