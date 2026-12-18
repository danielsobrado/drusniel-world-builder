import { addRoom, houseShell } from '../SettlementInteriorGeometry.js';
import { lightRanges } from './InteriorLightRanges.js';
import { InteriorBuilder } from './InteriorBuilder.js';
import { InteriorRoomIndex } from './InteriorRoomIndex.js';

/** Box-centred sphere of packed positions, as plain data a worker can post. */
export function batchBounds(positions) {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let axis = 0; axis < 3; axis++) {
      const value = positions[i + axis];
      if (value < low[axis]) low[axis] = value;
      if (value > high[axis]) high[axis] = value;
    }
  }
  const center = low.map((value, axis) => (value + high[axis]) * 0.5);
  let squared = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const dx = center[0] - positions[i], dy = center[1] - positions[i + 1], dz = center[2] - positions[i + 2];
    squared = Math.max(squared, dx * dx + dy * dy + dz * dz);
  }
  return { center, radius: Math.sqrt(squared) };
}

/**
 * One cell's rooms, without their street doorways. `ranges` follows the order of `buildings`.
 * @param {?{ bounce: object, moods: object[] }} lighting a traced bounce and each building's mood, or null for the standard bake
 */
export function* interiorCellJob(buildings, props, cellMetres, lighting = null, refine = false, worktops = null) {
  const lights = refine ? [] : null, ends = [];
  const builder = new InteriorBuilder({ cellMetres, bounce: lighting?.bounce });
  builder.worktops = worktops;
  builder.sourceMotion = Boolean(refine);
  builder.sealFloor = Boolean(refine);
  builder.fitShelves = refine || Boolean(lighting);
  const index = new InteriorRoomIndex();
  for (const [i, building] of buildings.entries()) {
    const shell = houseShell(building);
    addRoom(builder, building, shell, props, null, lighting?.moods[i]);
    if (lights) lights.push(lightRanges(builder.batches.batches, ends));
    index.record(builder.batches, building, shell);
    yield;
  }
  const groups = yield* builder.arraysJob();
  const bounds = [];
  for (const group of groups) {
    bounds.push(batchBounds(group.positions));
    yield;
  }
  return { groups, bounds, lights, ranges: index.rooms.map(room => room.ranges) };
}
