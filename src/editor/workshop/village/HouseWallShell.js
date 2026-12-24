import { beveledBox } from '../ProceduralWorkshopGeometry.js';
import { facadePoint } from './HouseFacade.js';

/** Metres kept clear beside and over an open doorway, so the sheet never edges into its reveal. */
const CLEAR = 0.04;

/** The one door the recipe builds standing open, if this wall holds it. */
function openDoor(kit, openings) {
  const id = kit.recipe.openDoorId;
  return id ? openings.find(opening => opening.door && opening.componentId === id) ?? null : null;
}

/** The parts of a wall's rectangle left round a doorway: beside it on either side, over it, and any sill under it. */
export function shellPieces(start, end, y0, y1, hole) {
  if (!hole) return [[start, end, y0, y1]];
  const left = Math.max(start, hole.u0), right = Math.min(end, hole.u1);
  return [[start, left, y0, y1], [right, end, y0, y1], [left, right, hole.y1, y1], [left, right, y0, hole.y0]]
    .filter(([a, b, bottom, top]) => b - a > 0.02 && top - bottom > 0.02);
}

/**
 * The continuous sheet behind a wall's planks, logs or plaster. Openings are inserts proud of it, except the
 * door standing open: that is cut through, because the room behind it is drawn.
 */
export function wallShell(kit, facade, { start, end, depth, d, openings = [] }) {
  const door = openDoor(kit, openings);
  const u = door && facade.length / 2 + door.centerX;
  const hole = door && { u0: u - door.width / 2 - CLEAR, u1: u + door.width / 2 + CLEAR,
    y0: facade.y0 + door.bottom, y1: facade.y0 + door.bottom + door.springHeight + door.radius + CLEAR };
  return shellPieces(start, end, facade.y0, facade.y1, hole).map(([a, b, y0, y1]) => beveledBox({
    width: b - a,
    height: y1 - y0,
    depth,
    position: facadePoint(facade, (a + b) / 2, (y0 + y1) / 2, d),
    rotation: [0, facade.yaw, 0],
    detail: 1,
    bevelRatio: 0.02,
  }));
}
