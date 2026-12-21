// P5 geometry (06-atmosphere): ray–sphere roots in a local up frame with the camera at
// (0, R+h, 0), the near-surface cancellation-safe discriminant, and the P7 slab test
// for local volumes (entry from outside allowed).

/**
 * Roots of |o + t·d| = r for unit d. `altitude`, when given, is |o| - surfaceRadius for
 * the cancellation-safe form (|o|-r)(|o|+r) near the surface.
 * @returns {[number, number]|null} sorted roots
 */
export function raySphere(o, d, r, altitude = null) {
  const b = o[0] * d[0] + o[1] * d[1] + o[2] * d[2];
  const length = Math.hypot(o[0], o[1], o[2]);
  const c = altitude === null ? length * length - r * r : (length - r) * (length + r);
  const disc = b * b - c;
  if (disc < 0) return null;
  const root = Math.sqrt(disc);
  // Stable pair: take the large-magnitude root directly and the other as c / q.
  const q = b > 0 ? -b - root : -b + root;
  if (q === 0) return [0, 0];
  const other = c / q;
  return q < other ? [q, other] : [other, q];
}

/**
 * The segment from an observer at radius `radius` along unit `d` to the first boundary.
 * @returns {{ distance: number, hitsGround: boolean }}
 */
export function atmosphereSegment(radius, d, R, Rt) {
  const o = [0, radius, 0];
  const ground = raySphere(o, d, R, radius - R);
  const groundHit = ground ? [ground[0], ground[1]].find(t => t > 1e-6) : undefined;
  if (groundHit !== undefined) return { distance: groundHit, hitsGround: true };
  const top = raySphere(o, d, Rt, radius - Rt);
  const far = top && top[1] > 0 ? top[1] : 0;
  return { distance: far, hitsGround: false };
}

/** Horizon cosine at radius r: -sqrt(max(0, 1 - (R/r)²)). */
export function horizonCosine(R, r) {
  return -Math.sqrt(Math.max(0, 1 - (R / r) ** 2));
}

/**
 * Slab intersection of a ray with an axis-aligned box. Rays starting inside return
 * tNear = 0. A parallel ray outside a slab misses.
 * @returns {[number, number]|null}
 */
export function rayBox(origin, direction, min, max) {
  let tNear = -Infinity;
  let tFar = Infinity;
  for (let k = 0; k < 3; k += 1) {
    if (Math.abs(direction[k]) < 1e-12) {
      if (origin[k] < min[k] || origin[k] > max[k]) return null;
      continue;
    }
    const t0 = (min[k] - origin[k]) / direction[k];
    const t1 = (max[k] - origin[k]) / direction[k];
    tNear = Math.max(tNear, Math.min(t0, t1));
    tFar = Math.min(tFar, Math.max(t0, t1));
  }
  if (tFar < Math.max(0, tNear)) return null;
  return [Math.max(0, tNear), tFar];
}
