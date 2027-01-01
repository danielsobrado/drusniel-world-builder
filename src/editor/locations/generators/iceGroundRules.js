/**
 * What ice is like by where it lies, asked of the volume itself: one rule for every cave and glacier, whatever its
 * plan or seed.
 */

const P = (x, y, z) => ({ x, y, z });
/** Where a piece's weight comes down, in its own sizes from its middle, and how uneven that ground may be. */
const FOOTING = [[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]], MAX_UNEVEN = 0.6;
/** Spots tried for a thing that does not fit where it was meant to go: rings this far apart, and steps round each. */
const RING = 0.8, RINGS = 4, TURNS = 8;
/** From how far over its plan height ground is looked for, and how far from it the ground may lie, metres. */
const LOOK_FROM = 3, NEAR_HEIGHT = 1.5;

/** The lowest ground under a piece of `size`, or null where it would hang over an edge or stick out of a slope. */
export function bedUnder(groundAt, x, z, size) {
  let low = Infinity, high = -Infinity;
  for (const [dx, dz] of FOOTING) {
    const y = groundAt(x + dx * size, z + dz * size);
    if (y === null || Number.isNaN(y)) return null;
    low = Math.min(low, y);
    high = Math.max(high, y);
  }
  return high - low > MAX_UNEVEN * size ? null : low;
}

/** The place nearest `at` where a thing of `size` metres stands firmly on the volume, or null. */
export function standOn(b, at, size) {
  const groundAt = (x, z) => b.terrainAt(x, at.y + LOOK_FROM, z);
  for (let ring = 0; ring <= RINGS; ring += 1) {
    for (let turn = 0; turn < (ring ? TURNS : 1); turn += 1) {
      const angle = turn / TURNS * Math.PI * 2;
      const x = at.x + Math.cos(angle) * ring * RING, z = at.z + Math.sin(angle) * ring * RING;
      const y = bedUnder(groundAt, x, z, size);
      if (y !== null && Math.abs(y - at.y) <= NEAR_HEIGHT) return P(x, y, z);
    }
  }
  return null;
}

/** Metres from a point on a face straight down to the ground before it, up to `reach`. */
export function heightOverGround(grid, p, n, reach = 6) {
  const out = grid.voxel * 1.5, step = grid.voxel;
  const x = p.x + n.x * out, z = p.z + n.z * out, from = p.y + n.y * out;
  for (let drop = 0; drop < reach; drop += step) {
    if (grid.sample(x, from - drop, z) < 0) return Math.max(0, drop - n.y * out);
  }
  return reach;
}
