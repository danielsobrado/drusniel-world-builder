import { CharacterMotor } from '../../../src/editor/collision/character/CharacterMotor.js';
import { TerrainCollisionProvider } from '../../../src/editor/collision/providers/TerrainCollisionProvider.js';
import { collisionChunkForCanonical } from '../../../src/editor/collision/colliders/ColliderBounds.js';
import { HOUSE_SHELL, houseShell } from '../../../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { planToWorld } from '../../../src/editor/world/settlements/view/SettlementPlacements.js';

const TOLERANCE = 1e-5;

export function checkEntrance({ kind, variant, path, views }, building, capsule) {
  const shell = building && houseShell(building);
  if (!shell || building.kind !== kind || building.variant !== variant) throw new Error('Missing enterable ' + kind);
  const clearance = capsule.radius + capsule.skinWidth;
  const [x, z] = path[views.threshold.at] ?? [];
  const [endX, endZ] = path.at(-1);
  if (path.some(p => p.length !== 2 || !p.every(Number.isFinite))
      || !(building.door.height >= capsule.bodyHeight && path[0][1] > shell.front
      && x >= shell.doorLeft + clearance && x <= shell.doorRight - clearance && z >= shell.inner && z <= shell.front
      && endX > shell.x0 && endX < shell.x1 && endZ > shell.back && endZ < shell.inner)) {
    throw new Error('Invalid entrance for ' + kind);
  }
}

export function roomPoint({ building, settlement, tileSize }, [x, z]) {
  const c = Math.cos(building.yaw), s = Math.sin(building.yaw);
  return planToWorld(settlement, tileSize, building.x + c * x + s * z, building.z - s * x + c * z);
}

export function reviewCamera(frame, feet, [x, height, z], player) {
  if (!feet || ![x, height, z].every(Number.isFinite)) throw new Error('Invalid camera anchor or target');
  const target = roomPoint(frame, [x, z]);
  const dx = feet.x - target.x, dz = feet.z - target.z;
  return { mode: 'player', x: feet.x, z: feet.z, heightAboveGround: player.eyeHeight, fov: player.fovDegrees,
    yaw: Math.atan2(dx, dz), pitch: Math.atan2(frame.building.pad + HOUSE_SHELL.floorOffset + height - feet.y - player.eyeHeight, Math.hypot(dx, dz)) };
}

// Settlement boxes are owned by their centres. Include neighbours across chunk seams.
export function routeColliders(provider, path) {
  const chunks = new Map();
  for (const point of path) {
    const { chunkX, chunkZ } = collisionChunkForCanonical(point.x, point.z, provider.chunkWorldSize);
    for (let x = chunkX - 1; x <= chunkX + 1; x++) for (let z = chunkZ - 1; z <= chunkZ + 1; z++) {
      const key = x + ',' + z;
      if (!chunks.has(key)) chunks.set(key, provider.buildChunkData(x, z).colliders);
    }
  }
  const xs = path.map(p => p.x), zs = path.map(p => p.z);
  const x0 = Math.min(...xs) - 1, x1 = Math.max(...xs) + 1, z0 = Math.min(...zs) - 1, z1 = Math.max(...zs) + 1;
  return [...chunks.values()].flat().filter(({ aabb }) =>
    aabb.minX <= x1 && aabb.maxX >= x0 && aabb.minZ <= z1 && aabb.maxZ >= z0);
}

export function walkRoute({ path, colliders, getHeight, player, capsule, spacing }) {
  if (!(spacing > 0 && spacing <= capsule.maxSubstepDistance) || path.length < 2) throw new Error('Invalid review path or spacing');
  const terrainProvider = new TerrainCollisionProvider({ getHeight, sampleDistance: capsule.radius });
  const motor = new CharacterMotor({
    collisionRuntime: {
      checkMovementReadiness: () => ({ ready: true }),
      querySweptCapsule: () => colliders,
    },
    terrainProvider, config: capsule, stepHeight: player.stepHeight, groundSnapDistance: player.groundSnapDistance,
  });
  let start = { ...path[0], y: getHeight(path[0].x, path[0].z) };
  if (!Number.isFinite(start.y)) throw new Error('Missing terrain at route start');
  motor.reset(start);
  const stops = [start];
  let samples = 0;
  for (const end of [...path.slice(1), ...path.slice(0, -1).reverse()]) {
    const dx = end.x - start.x, dz = end.z - start.z;
    const steps = Math.ceil((Math.hypot(dx, dz) - TOLERANCE) / spacing);
    if (!Number.isSafeInteger(steps) || steps < 1) throw new Error('Invalid waypoint');
    const displacement = { x: dx / steps, z: dz / steps };
    for (let i = 0; i < steps; i++) {
      const result = motor.move({ start, displacement, grounded: true });
      const { x, z } = result.position;
      if (![x, z, result.supportHeight].every(Number.isFinite) || !result.ready || result.blocked || result.slopeConstrained || !result.supportWalkable || result.stepped
          || Math.abs(result.supportHeight - start.y) > player.groundSnapDistance) {
        throw new Error('Blocked at sample ' + samples + ' ' + JSON.stringify({ x, z, support: result.supportHeight, source: result.hit?.sourceId }));
      }
      start = { x, z, y: result.supportHeight };
      samples++;
    }
    if (Math.hypot(start.x - end.x, start.z - end.z) > TOLERANCE) throw new Error('Missed waypoint');
    stops.push(start);
  }
  return { samples, stops: stops.slice(0, path.length) };
}
