/**
 * The map's own roads as a town meets them, in plan space. A town is built round them: they are its
 * main streets, its gates stand on them, and nothing else may (SettlementOccupancy).
 */

/** A road that comes no nearer to the middle than this share of the town's radius only passes by. */
const SERVES = 0.6;
/** How far out, as a share of the radius, a road's direction is taken, and how far it has to run to lead anywhere. */
const LEAVES = 1.15;

/**
 * @param {{ width: number, points: { x: number, z: number }[] }[]} tracks in world cells (TrailGrading.tracksNear)
 * @param {{ cellX: number, cellZ: number }} settlement
 * @param {number} tileSize metres per cell
 */
export function roadsInPlan(tracks, { cellX, cellZ }, tileSize) {
  return tracks.map(({ width, points }) => ({ kind: 'road', width, points: points.map(({ x, z }) => [(x - cellX) * tileSize, (z - cellZ) * tileSize]) }));
}

const reachOf = ([x, z]) => Math.hypot(x, z);

/**
 * The ways out of town: each road that serves it, from its nearest point outward, with the bearing it
 * leaves on. In the roads' own order, so the busiest come first.
 */
export function roadsOut(roads, radius) {
  const arms = [];
  for (const { width, points } of roads) {
    const nearest = points.reduce((best, point, index) => (reachOf(point) < reachOf(points[best]) ? index : best), 0);
    if (reachOf(points[nearest]) > radius * SERVES) continue;
    for (const arm of [points.slice(nearest), points.slice(0, nearest + 1).reverse()]) {
      const exit = arm.find((point) => reachOf(point) >= radius * LEAVES);
      if (exit) arms.push({ width, points: arm, bearing: Math.atan2(exit[0], exit[1]) });
    }
  }
  return arms;
}

/** A way out as a street: from the square's rim along the road, as far as `reach` or the first ground it cannot be built on. */
export function roadStreet({ points }, squareRadius, reach, isBuildable) {
  let first = 0;
  for (let index = 0; index < points.length; index += 1) if (reachOf(points[index]) <= squareRadius) first = index + 1;
  const street = [];
  if (squareRadius > 0 && first < points.length) {
    const [x, z] = points[first], scale = squareRadius / reachOf(points[first]);
    street.push([x * scale, z * scale]);
  }
  for (const point of points.slice(first)) {
    if (reachOf(point) > reach || !isBuildable(...point)) break;
    street.push(point);
  }
  return street;
}
