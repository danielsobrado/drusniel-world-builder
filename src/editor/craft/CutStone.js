import { createRng } from '../locations/gen/noise.js';

/**
 * Stone cut by hand, after the House Lab's dressings (`ProceduralWorkshopHewnStone.js`): most corners worn round by amounts
 * of their own, some with a piece lost, and no two edges quite alike. One rule for every builder that lays a block: halls,
 * towns, bridges, doorsteps. Points only ever move inwards, so a stone never reaches into its neighbour. Plain arrays and no
 * three, so it runs in any worker.
 */

/** What a corner loses along each of its edges, as shares of the stone's least side, and the most of it in metres. */
const WORN = Object.freeze([0, 0.055]), LOST = Object.freeze([0.16, 0.34]), LOST_SHARE = 0.13, MOST = 0.13;
/** The share of an edge's flat run that one corner may take. */
const FLAT = 0.36;
/** The share of its least side a bevel may take. */
const THIN = 0.16;
/** How far a corner stands in from true. */
const SKEW = 0.05, SKEW_MOST = 0.022;

/**
 * A stone is 24 points, three to a corner, one on each face that meets there: `8 * axis + corner`. Corners run
 * --- +-- +-+ --+ in x and z, below and then above.
 */
const X = (corner) => corner, Y = (corner) => 8 + corner, Z = (corner) => 16 + corner;
/** Its faces, counter-clockwise from outside: six broad ones, twelve edges and eight corners. */
export const STONE_FACES = Object.freeze([
  // Below, above, front, back, right, left.
  [Y(0), Y(1), Y(2), Y(3)], [Y(7), Y(6), Y(5), Y(4)], [Z(3), Z(2), Z(6), Z(7)], [Z(1), Z(0), Z(4), Z(5)], [X(2), X(1), X(5), X(6)], [X(0), X(3), X(7), X(4)],
  // Four edges below, four above, four upright.
  [Y(3), Y(2), Z(2), Z(3)], [Y(1), Y(0), Z(0), Z(1)], [Y(2), Y(1), X(1), X(2)], [Y(0), Y(3), X(3), X(0)],
  [Z(7), Z(6), Y(6), Y(7)], [Z(5), Z(4), Y(4), Y(5)], [X(6), X(5), Y(5), Y(6)], [X(4), X(7), Y(7), Y(4)],
  [Z(2), X(2), X(6), Z(6)], [X(3), Z(3), Z(7), X(7)], [X(1), Z(1), Z(5), X(5)], [Z(0), X(0), X(4), Z(4)],
  [Y(0), X(0), Z(0)], [Y(1), Z(1), X(1)], [Y(2), X(2), Z(2)], [Y(3), Z(3), X(3)],
  [Y(4), Z(4), X(4)], [Y(5), X(5), Z(5)], [Y(6), Z(6), X(6)], [Y(7), X(7), Z(7)],
]);
/** The same as a triangle list. */
export const PRISM = Object.freeze(STONE_FACES.flatMap(([a, b, c, d]) => (d === undefined ? [a, b, c] : [a, b, c, a, c, d])));
/** The corner at the other end of a corner's edge along each axis. */
const ACROSS = Object.freeze([[1, 0, 3, 2, 5, 4, 7, 6], [4, 5, 6, 7, 0, 1, 2, 3], [3, 2, 1, 0, 7, 6, 5, 4]]);

const within = (random, [low, high]) => low + random() * (high - low);
const between = (from, to) => to.map((value, axis) => value - from[axis]);
const length = (vector) => Math.hypot(...vector);
const unit = (vector) => { const whole = length(vector) || 1; return vector.map((value) => value / whole); };
const along = (point, direction, distance) => point.map((value, axis) => value + direction[axis] * distance);

/** The 24 points of the block between eight `corners`, its edges cut back by `bevel` metres, less on a thin stone. */
export function blockPoints(corners, bevel) {
  const least = Math.min(...corners.flatMap((corner, index) => ACROSS.map((across) => length(between(corner, corners[across[index]])))));
  const cut = Math.min(bevel, least * THIN);
  return [0, 1, 2].flatMap((axis) => corners.map((corner, index) => [0, 1, 2].reduce((point, edge) => (
    edge === axis ? point : along(point, unit(between(corner, corners[ACROSS[edge][index]])), cut)), corner)));
}

/** The longest edge of a stone's `points`. */
export function longestEdge(points) {
  return Math.max(...[0, 1, 2].map((axis) => length(between(points[axis * 8], points[axis * 8 + ACROSS[axis][0]]))));
}

/** `points` after the years, every corner by an amount of its own; `rough` 1 is masonry, less is finer work. */
export function wornPoints(points, seed, rough = 1) {
  const random = createRng(seed ^ 0x57a3), moved = points.map((point) => [...point]);
  for (let corner = 0; corner < 8; corner += 1) {
    const edges = [0, 1, 2].map((axis) => between(points[axis * 8 + corner], points[axis * 8 + ACROSS[axis][corner]])), lengths = edges.map(length);
    const least = Math.min(...lengths), loss = random() < LOST_SHARE * rough ? LOST : WORN;
    for (let edge = 0; edge < 3; edge += 1) {
      const aside = (edge + 1) % 3 * 8, flat = length(between(points[aside + corner], points[aside + ACROSS[edge][corner]]));
      const lost = Math.min(MOST, least * within(random, loss), flat * FLAT) * rough, skew = Math.min(SKEW_MOST, least * SKEW * random()) * rough;
      for (let axis = 0; axis < 3; axis += 1) {
        const at = axis * 8 + corner;
        moved[at] = along(moved[at], unit(edges[edge]), skew + (axis === edge ? 0 : lost));
      }
    }
  }
  return moved;
}

/**
 * Normals of the 24 points. Each broad face stays flat to its rim, and only the worn edge turns from one to the next: a
 * normal that leans anywhere on a broad face shades the whole stone as a cushion.
 */
export function softNormals(points) {
  const normals = [];
  for (const face of STONE_FACES.slice(0, 6)) {
    const [a, b, c, d] = face.map((point) => points[point]), [x, y, z] = between(a, c), [u, v, w] = between(b, d);
    const normal = unit([y * w - z * v, z * u - x * w, x * v - y * u]);
    for (const point of face) normals[point] = normal;
  }
  return normals;
}

/** The eight corners of an upright box, for `cutBlock`. */
export function boxCorners(x0, x1, y0, y1, z0, z1) {
  return [y0, y1].flatMap((y) => [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]]);
}

/** A hand-cut stone between eight corners: its 24 points and their normals, drawn by `STONE_FACES`. */
export function cutBlock(corners, seed, { bevel = 0.026, rough = 1 } = {}) {
  const points = wornPoints(blockPoints(corners, bevel), seed, rough);
  return { points, normals: softNormals(points) };
}
