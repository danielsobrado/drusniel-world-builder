import { houseShell } from '../SettlementInteriorGeometry.js';
import { INTERIOR_BATCH_CELL_METRES } from './InteriorBatchStore.js';

/**
 * A room shows only through its doorway: the leaded panes are opaque. So a cell's rooms need
 * drawing only while one of its doorways is near, turned to the eye and in front of it. Without
 * this, standing within reach of a 256 m cell drew every room in it, of which about nine in 250
 * could be seen. While a cell's rooms are not drawn, a dark panel closes its doorways (`buildExteriorDoorway`).
 */

/** Metres a doorway is seen from; past it the opening is about ten pixels wide and the dark panel stands in for the room. */
const RANGE = 60;
/** Metres round a building within which its room always draws: the eye may be in it or in its wall. */
const NEAR = 3;
/** Metres behind the façade's plane still taken as in front of it. */
const PLANE_MARGIN = 1;
/** Added to the half-angle of the view, in radians, so a turn never uncovers an empty doorway. */
const TURN_MARGIN = 0.35;

const cellKey = (x, z, size) => `${Math.floor(x / size)}:${Math.floor(z / size)}`;

/** The doorways of a plan by interior batch cell, in the settlement's frame (z as in the world). */
export function roomDoorways(buildings, size = INTERIOR_BATCH_CELL_METRES) {
  const cells = new Map();
  for (const building of buildings) {
    const shell = houseShell(building);
    if (!shell) continue;
    const x = building.x, z = -building.z;
    const cos = Math.cos(building.yaw), sin = Math.sin(building.yaw);
    const across = (shell.doorLeft + shell.doorRight) / 2;
    const key = cellKey(x, z, size);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push({
      x, z,
      reach: NEAR + Math.hypot(Math.max(Math.abs(shell.x0), Math.abs(shell.x1)), Math.max(Math.abs(shell.back), Math.abs(shell.front))),
      doorX: x + across * cos + shell.front * sin,
      doorZ: z + across * sin - shell.front * cos,
      outX: sin, outZ: -cos,
    });
  }
  return cells;
}

/**
 * The eye in a settlement's frame, or null where the rule does not hold: no perspective camera,
 * or one looking so steeply that its heading says little about what is in view.
 */
export function doorwayEye(camera, origin, centre) {
  if (!camera?.isPerspectiveCamera) return null;
  const m = camera.matrixWorld.elements;
  const flat = Math.hypot(m[8], m[10]);
  if (flat < 0.8) return null;
  const halfWidth = Math.atan(Math.tan(camera.fov * Math.PI / 360) / camera.zoom * camera.aspect / flat);
  return { x: m[12] + origin.x - centre.x, z: m[14] + origin.z - centre.z,
    aheadX: -m[8] / flat, aheadZ: -m[10] / flat, cosHalf: Math.cos(Math.min(Math.PI, halfWidth + TURN_MARGIN)) };
}

/** Whether any of a cell's rooms can be seen from `eye`. */
export function anyRoomSeen(doorways, eye) {
  for (const door of doorways) {
    if (Math.hypot(door.x - eye.x, door.z - eye.z) < door.reach) return true;
    const dx = door.doorX - eye.x, dz = door.doorZ - eye.z, distance = Math.hypot(dx, dz);
    if (distance < RANGE && -(dx * door.outX + dz * door.outZ) > -PLANE_MARGIN
      && dx * eye.aheadX + dz * eye.aheadZ >= distance * eye.cosHalf) return true;
  }
  return false;
}
