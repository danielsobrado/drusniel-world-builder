import { HOUSE_SHELL } from '../../../world/settlements/view/SettlementInteriorGeometry.js';
import { planToWorld } from '../../../world/settlements/view/SettlementPlacements.js';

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

export function tavernCameras(control, settings, study = null) {
  const { town } = control;
  const { building, cameras } = control.rooms.find(room => room.building.kind === 'tavern');
  const settlement = { cellX: town.centre.x / town.tileSize, cellZ: -town.centre.z / town.tileSize };
  const frame = { building, settlement, tileSize: town.tileSize };
  const player = { eyeHeight: cameras.room.heightAboveGround, fovDegrees: cameras.room.fov };
  const poses = { ...cameras };
  for (const [name, { feet, target }] of Object.entries(settings.views)) {
    poses[name] = reviewCamera(frame, { ...roomPoint(frame, feet), y: building.pad }, target, player);
  }
  for (const [name, { feet, target, height }] of Object.entries(study?.views ?? {})) {
    const pose = reviewCamera(frame, { ...roomPoint(frame, feet), y: building.pad }, target, { ...player, eyeHeight: height ?? player.eyeHeight });
    poses[name] = height ? { ...pose, mode: 'fly' } : pose;
  }
  return poses;
}
