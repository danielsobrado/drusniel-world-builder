import { houseShell } from '../SettlementInteriorGeometry.js';
import { INTERIOR_BATCH_CELL_METRES } from './InteriorBatchStore.js';

/**
 * No room shows from the street: the leaded panes are opaque, and an open door has a dark panel across
 * it because the shell's masonry is never cut (`buildExteriorDoorway`). So a cell's rooms need drawing
 * only while the eye is at or in one of its houses. Whoever cuts a doorway through (`openEntrance`)
 * must leave its mesh without an `interiorCell`, as the tavern review does, or widen this rule.
 */

/** Metres round a house within which its room draws, so it is there before the eye passes the panel. */
const NEAR = 3;

const cellKey = (x, z) => `${Math.floor(x / INTERIOR_BATCH_CELL_METRES)}:${Math.floor(z / INTERIOR_BATCH_CELL_METRES)}`;

/** The enterable houses of a plan by interior batch cell, in the settlement's frame (z as in the world). */
export function roomReaches(buildings) {
  const cells = new Map();
  for (const building of buildings) {
    const shell = houseShell(building);
    if (!shell) continue;
    const x = building.x, z = -building.z, key = cellKey(x, z);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push({ x, z,
      reach: NEAR + Math.hypot(Math.max(Math.abs(shell.x0), Math.abs(shell.x1)), Math.max(Math.abs(shell.back), Math.abs(shell.front))) });
  }
  return cells;
}

/** The camera in a settlement's frame, or null without one. */
export function roomEye(camera, origin, centre) {
  if (!camera) return null;
  const m = camera.matrixWorld.elements;
  return { x: m[12] + origin.x - centre.x, z: m[14] + origin.z - centre.z };
}

/** Whether `eye` is at or in any of these houses. */
export function anyRoomReached(houses, eye) {
  return houses.some(({ x, z, reach }) => Math.hypot(x - eye.x, z - eye.z) < reach);
}
