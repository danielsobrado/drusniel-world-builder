import { houseShell } from '../SettlementInteriorGeometry.js';

/**
 * The enterable buildings of a plan by spatial cell. Bounds are settlement-local
 * and cover every room and doorway at any yaw.
 */
export function interiorCells(buildings, metres) {
  const cells = new Map();
  for (const building of buildings) {
    const shell = houseShell(building);
    if (!shell) continue;
    const x = building.x, z = -building.z;
    const key = `${Math.floor(x / metres)}:${Math.floor(z / metres)}`;
    let cell = cells.get(key);
    if (!cell) {
      cells.set(key, cell = { key, buildings: [], minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity,
        meshes: null, rooms: null, failed: false });
    }
    const reach = Math.hypot(Math.max(Math.abs(shell.x0), Math.abs(shell.x1)), Math.max(Math.abs(shell.back), Math.abs(shell.front)));
    cell.buildings.push(building);
    cell.minX = Math.min(cell.minX, x - reach);
    cell.maxX = Math.max(cell.maxX, x + reach);
    cell.minZ = Math.min(cell.minZ, z - reach);
    cell.maxZ = Math.max(cell.maxZ, z + reach);
  }
  return [...cells.values()];
}

/** Metres from a settlement-local point to a cell's bounds, zero inside. */
export function cellGap(cell, x, z) {
  return Math.hypot(Math.max(cell.minX - x, 0, x - cell.maxX), Math.max(cell.minZ - z, 0, z - cell.maxZ));
}
