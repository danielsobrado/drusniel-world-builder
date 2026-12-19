import { solidBoxes } from './RoomOcclusion.js';

/**
 * Whether furniture stands between a point and a light: the floor under a
 * table is out of its candle's reach, a counter shades the floor behind it
 * from the hearth, and shelves keep the door's daylight off the wall they stand
 * against. Tested while a room is built (InteriorBuilder), against the solid
 * boxes RoomPlan already lists, so it costs nothing to draw.
 *
 * A piece that holds the light itself (shelves under a window, the hearth round
 * its fire) does not block it, and nothing standing inside a piece's box is
 * hidden by that box.
 *
 * @param {number} floor the floor height
 * @param {{ solid?: number[] }[]} pieces RoomPlan pieces
 * @returns {(point: number[], n: number[], at: number[]) => boolean} true when blocked
 */
export function roomShadow(floor, pieces) {
  const boxes = solidBoxes(floor, pieces);
  if (!boxes.length) return null;
  // What can block each light, worked out once per light rather than per vertex.
  const blockers = new Map();
  return (point, n, at) => {
    let candidates = blockers.get(at);
    if (!candidates) blockers.set(at, candidates = boxes.filter((box) => !contains(box, at)));
    // Start just off the surface, so a piece's own faces do not block themselves.
    const px = point[0] + n[0] * 0.02;
    const py = point[1] + n[1] * 0.02;
    const pz = point[2] + n[2] * 0.02;
    const x0 = Math.min(px, at[0]), x1 = Math.max(px, at[0]);
    const y0 = Math.min(py, at[1]), y1 = Math.max(py, at[1]);
    const z0 = Math.min(pz, at[2]), z1 = Math.max(pz, at[2]);
    for (let i = 0; i < candidates.length; i++) {
      const box = candidates[i];
      // Cheap reject: the segment's bounds miss the box.
      if (x1 < box[0] || x0 > box[1]) continue;
      if (y1 < box[2] || y0 > box[3]) continue;
      if (z1 < box[4] || z0 > box[5]) continue;
      // What stands in a piece (books on its shelves, a cask in its stack) is not hidden by its own box;
      // the floor under it is.
      if (px > box[0] && px < box[1] && py > box[2] + 0.05 && py < box[3] && pz > box[4] && pz < box[5]) continue;
      if (crosses(box, px, py, pz, at[0] - px, at[1] - py, at[2] - pz)) return true;
    }
    return false;
  };
}

function contains(box, [x, y, z]) {
  return x >= box[0] && x <= box[1] && y >= box[2] && y <= box[3] && z >= box[4] && z <= box[5];
}

// The segment's entry and exit along it, 0..1, narrowed axis by axis (scratch: this runs per vertex).
let near = 0;
let far = 1;

/** Narrow [near, far] to where the segment is between low and high on one axis; false once it misses. */
function slab(origin, step, low, high) {
  if (Math.abs(step) < 1e-9) return origin >= low && origin <= high;
  let t0 = (low - origin) / step;
  let t1 = (high - origin) / step;
  if (t0 > t1) { const swap = t0; t0 = t1; t1 = swap; }
  if (t0 > near) near = t0;
  if (t1 < far) far = t1;
  return near <= far;
}

/** Slab test: does the segment p → p + d pass through the box? */
function crosses(box, px, py, pz, dx, dy, dz) {
  near = 0;
  far = 1;
  return slab(px, dx, box[0], box[1]) && slab(py, dy, box[2], box[3]) && slab(pz, dz, box[4], box[5]);
}
