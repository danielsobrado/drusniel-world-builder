import { addRoom, houseShell } from '../SettlementInteriorGeometry.js';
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

/** One cell's standard rooms, without their street doorways. `ranges` follows the order of `buildings`. */
export function* interiorCellJob(buildings, props, cellMetres, bounce = null) {
  const builder = new InteriorBuilder({ cellMetres, bounce });
  const index = new InteriorRoomIndex();
  for (const building of buildings) {
    const shell = houseShell(building);
    addRoom(builder, building, shell, props);
    index.record(builder.batches, building, shell);
    yield;
  }
  const groups = yield* builder.arraysJob();
  const bounds = [];
  for (const group of groups) {
    bounds.push(batchBounds(group.positions));
    yield;
  }
  return { groups, bounds, ranges: index.rooms.map(room => room.ranges) };
}
