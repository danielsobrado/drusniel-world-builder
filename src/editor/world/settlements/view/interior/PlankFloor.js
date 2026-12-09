import { seeded } from './RoomPlan.js';

/**
 * A room's floor as separate boards instead of one textured slab: long boards
 * of mixed width, butt joints staggered from row to row, each board a little
 * sunk or tilted, its own stretch of the timber texture and its own shade, a
 * few of them older and darker. The gaps between them show a dark joist void.
 *
 * Boards run along the room's longer side. Each board is one quad (cut into
 * cells by `InteriorBuilder.quad` for baked light), so a room costs a few
 * hundred triangles, not thousands.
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
});

const range = (random, [low, high]) => low + (high - low) * random();

/**
 * @param {import('./InteriorBuilder.js').InteriorBuilder} b aimed at the building, material already chosen
 * @param {number} x0 @param {number} x1 @param {number} z0 @param {number} z1 the room, footprint frame
 * @param {number} y floor height
 * @param {number[]} tint the boards' base colour
 * @param {number} seed same seed, same floor
 */
export function plankFloor(b, x0, x1, z0, z1, y, tint, seed, spec = PLANK_FLOOR) {
  const random = seeded(seed);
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
      const uv = [random() * 40, random() * 40];
      const ya = y + sink - tilt;
      const ye = y + sink + tilt;
      const across = w + width - spec.gap;
      // a→b crosses the board so v runs along it: the timber's grain runs along v.
      b.quad(at(a, w, ya), at(a, across, ya), at(e, across, ye), at(e, w, ye), [0, 1, 0], color, spec.density, uv);
      count += 1;
    }
    w += width;
  }
  return count;
}
