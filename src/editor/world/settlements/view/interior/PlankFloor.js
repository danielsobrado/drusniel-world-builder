import { seeded } from './RoomPlan.js';

/**
 * A room's floor as separate boards instead of one textured slab: long boards
 * of mixed width, butt joints staggered from row to row, each board a little
 * sunk or tilted, its own stretch of the timber texture and its own shade, a
 * few of them older and darker. The gaps between them show a dark joist void.
 *
 * The floor is used: dirt gathers along the walls, and feet have worn a paler
 * path from the door to the hearth. Both are painted per vertex, so each board
 * is cut into short pieces (its texture running on unbroken) for the shading to
 * follow; a room still costs a few hundred triangles.
 *
 * Boards run along the room's longer side.
 */
export const PLANK_FLOOR = Object.freeze({
  width: [0.17, 0.27],
  length: [1.2, 3.4],
  gap: 0.007,
  /** Depth of the dark void under the boards that the gaps show. */
  void: 0.03,
  sink: [-0.006, 0.0015],
  tilt: 0.005,
  /** Share of older, darker boards, and how dark they get. */
  darkShare: 0.15,
  dark: [0.62, 0.8],
  shade: [0.9, 1.08],
  voidShade: 0.18,
  density: 0.7,
  /** Longest piece a board is cut into, so wall dirt and wear shade smoothly. */
  piece: 0.5,
  /** Darkening at the wall, and how far from it the dirt fades (metres). */
  grime: 0.5,
  grimeReach: 0.3,
  /** Brightening along the worn path, its half-width, and how far it pales the wood. */
  wear: 0.24,
  wearWidth: 0.45,
  wearPale: 0.45,
});

const range = (random, [low, high]) => low + (high - low) * random();

/**
 * @param {import('./InteriorBuilder.js').InteriorBuilder} b aimed at the building, material already chosen
 * @param {number} x0 @param {number} x1 @param {number} z0 @param {number} z1 the room, footprint frame
 * @param {number} y floor height
 * @param {number[]} tint the boards' base colour
 * @param {number} seed same seed, same floor
 * @param {{from: number[], to: number[]}} [path] the worn path, footprint-frame `[x, z]` ends
 */
export function plankFloor(b, x0, x1, z0, z1, y, tint, seed, path = null, spec = PLANK_FLOOR) {
  const random = seeded(seed);
  const tone = wornTone(x0, x1, z0, z1, path, spec);
  b.slab(x0, x1, z0, z1, y - spec.void, true, tint.map((channel) => channel * spec.voidShade), spec.density);
  const alongX = x1 - x0 >= z1 - z0;
  const [l0, l1, w0, w1] = alongX ? [x0, x1, z0, z1] : [z0, z1, x0, x1];
  // Corners in footprint frame from (along, across) and a height.
  const at = (l, w, h) => (alongX ? [l, h, w] : [w, h, l]);
  let count = 0;
  for (let w = w0; w < w1 - 0.02;) {
    const width = Math.min(range(random, spec.width), w1 - w);
    for (let l = l0 - random() * 1.5; l < l1;) {
      const length = range(random, spec.length);
      const a = Math.max(l, l0);
      const e = Math.min(l + length, l1) - spec.gap;
      l += length;
      if (e - a < 0.15) continue;
      const sink = range(random, spec.sink);
      const tilt = (random() * 2 - 1) * spec.tilt;
      const shade = random() < spec.darkShare ? range(random, spec.dark) : range(random, spec.shade);
      const warm = 0.96 + random() * 0.06;
      const color = [tint[0] * shade * warm, tint[1] * shade, tint[2] * shade / warm];
      const u = random() * 40;
      const v = random() * 40;
      const paint = (point) => tone(color, point);
      const across = w + width - spec.gap;
      const pieces = Math.ceil((e - a) / spec.piece);
      for (let piece = 0; piece < pieces; piece += 1) {
        const s0 = a + (e - a) * piece / pieces;
        const s1 = a + (e - a) * (piece + 1) / pieces;
        // The board tilts end to end: its height runs from sink − tilt to sink + tilt.
        const h0 = y + sink + tilt * (2 * (s0 - a) / (e - a) - 1);
        const h1 = y + sink + tilt * (2 * (s1 - a) / (e - a) - 1);
        // a→b crosses the board so v runs along it: the timber's grain runs along v.
        const spacing = path?.feet && b.detailContacts.spacing;
        if (spacing) {
          const mx = (s0 + s1) / 2, mz = (w + across) / 2;
          const x = alongX ? mx : mz, z = alongX ? mz : mx;
          b.fineContact = path.feet.some(([fx, fz, dx, dz]) =>
            Math.abs(fx - x) <= dx + (alongX ? s1 - s0 : width) / 2 &&
            Math.abs(fz - z) <= dz + (alongX ? width : s1 - s0) / 2);
        }
        b.quad(at(s0, w, h0), at(s0, across, h0), at(s1, across, h1), at(s1, w, h1), [0, 1, 0], paint, spec.density, [u, v + (s0 - a) * spec.density], b.fineContact ? spacing : undefined);
        if (spacing) b.fineContact = false;
      }
      count += 1;
    }
    w += width;
  }
  return count;
}

/**
 * A board colour at a footprint-frame point: darker near the walls, paler and
 * a little lighter on the worn path. Returns one scratch array, read at once.
 */
function wornTone(x0, x1, z0, z1, path, spec) {
  const out = [0, 0, 0];
  const [fx, fz] = path?.from ?? [0, 0];
  const dx = (path?.to[0] ?? 0) - fx;
  const dz = (path?.to[1] ?? 0) - fz;
  const span = dx * dx + dz * dz || 1;
  return (color, [x, , z]) => {
    const wall = Math.max(0, Math.min(x - x0, x1 - x, z - z0, z1 - z));
    const dirt = 1 - spec.grime * Math.exp(-wall / spec.grimeReach);
    let wear = 0;
    if (path) {
      const t = Math.min(1, Math.max(0, ((x - fx) * dx + (z - fz) * dz) / span));
      const off = Math.hypot(x - fx - dx * t, z - fz - dz * t) / spec.wearWidth;
      wear = spec.wear * Math.exp(-off * off);
    }
    const grey = (color[0] + color[1] + color[2]) / 3;
    const pale = (wear / spec.wear || 0) * spec.wearPale;
    for (let channel = 0; channel < 3; channel += 1) {
      out[channel] = (color[channel] + (grey - color[channel]) * pale) * dirt * (1 + wear);
    }
    return out;
  };
}

/** Receiver footprints, in the same frame and dimensions as the trestles. */
export function floorSupports(pieces, timber) {
  const feet = [];
  for (const p of pieces) {
    if (p.type === 'table' || (p.type === 'bench' && !p.back)) {
      const spec = timber[p.type];
      const [width, depth] = spec.shoe ?? spec.post;
      const reach = (p.width ?? p.length) / 2 - spec.supportInset;
      for (const side of [-1, 1]) feet.push([p.x + side * reach, p.z, width / 2, depth / 2]);
    } else if (p.type === 'cask' || p.type === 'stool') {
      const radius = p.type === 'cask' ? 0.27 : 0.19;
      feet.push([p.x, p.z, radius, radius]);
    }
  }
  return feet;
}
