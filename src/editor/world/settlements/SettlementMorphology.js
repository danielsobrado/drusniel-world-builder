/**
 * Terrain-aware urban morphology refinements for settlements.
 *
 * Preserves canonical Azgaar major roads (`main`, `avenue`) and settlement
 * anchors while refining secondary local lanes along terrain contours and
 * adding narrow pedestrian alleys in larger towns and cities.
 */

const SLOPE_TRIGGER = 0.10;
const MAX_CONTOUR_SHIFT = 2.8;
const GRADIENT_STEP = 3.0;
const ALLEY_WIDTH = 2.4;

/**
 * Gently bends interior waypoints of secondary local lanes (`kind === 'lane'`)
 * along terrain contours where local slope exceeds 10%. Never moves endpoints
 * or canonical Azgaar main roads/avenues.
 */
export function contourRefineLanes(streets, sampleHeight, isBuildable) {
  if (typeof sampleHeight !== 'function') return streets;
  return streets.map((street) => {
    if (street.kind !== 'lane' || (street.points?.length ?? 0) < 3) return street;
    const refined = street.points.map((pt, index) => {
      if (index === 0 || index === street.points.length - 1) return pt;
      const [x, z] = pt;
      const hx = (sampleHeight(x + GRADIENT_STEP, z) - sampleHeight(x - GRADIENT_STEP, z)) / (GRADIENT_STEP * 2);
      const hz = (sampleHeight(x, z + GRADIENT_STEP) - sampleHeight(x, z - GRADIENT_STEP)) / (GRADIENT_STEP * 2);
      const slope = Math.hypot(hx, hz);
      if (!Number.isFinite(slope) || slope < SLOPE_TRIGGER) return pt;
      // Tangent along terrain contour (perpendicular to steepest uphill gradient).
      const tx = -hz / slope;
      const tz = hx / slope;
      const prev = street.points[index - 1];
      const next = street.points[index + 1];
      const dirX = next[0] - prev[0];
      const dirZ = next[1] - prev[1];
      const sign = (tx * dirX + tz * dirZ) >= 0 ? 1 : -1;
      const shift = Math.min(MAX_CONTOUR_SHIFT, (slope - SLOPE_TRIGGER) * 9.0);
      const nx = x + tx * sign * shift;
      const nz = z + tz * sign * shift;
      if (typeof isBuildable === 'function' && !isBuildable(nx, nz)) return pt;
      return [nx, nz];
    });
    return { ...street, points: refined };
  });
}

/**
 * Generates narrow pedestrian alleys (`kind: 'alley'`) in towns and cities
 * (`rank >= 2`), branching cleanly from secondary streets without intruding
 * into market squares or unbuildable ground.
 */
export function planPedestrianAlleys({ streets, squares = [], profile, isBuildable, random }) {
  if ((profile?.rank ?? 0) < 2) return [];
  const alleys = [];
  const maxAlleys = Math.min(8, profile.rank * 2);
  const candidates = streets.filter((s) => (s.kind === 'ring' || s.kind === 'lane') && (s.points?.length ?? 0) >= 2);
  for (const street of candidates) {
    if (alleys.length >= maxAlleys) break;
    const midIdx = Math.floor(street.points.length / 2);
    const a = street.points[Math.max(0, midIdx - 1)];
    const b = street.points[Math.min(street.points.length - 1, midIdx)];
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (segLen < 6) continue;
    const mx = (a[0] + b[0]) * 0.5;
    const mz = (a[1] + b[1]) * 0.5;
    const preferredSide = random() < 0.5 ? 1 : -1;
    const alleyLen = 14 + random() * 10;
    for (const side of [preferredSide, -preferredSide]) {
      const nx = (-(b[1] - a[1]) / segLen) * side;
      const nz = ((b[0] - a[0]) / segLen) * side;
      const ex = mx + nx * alleyLen;
      const ez = mz + nz * alleyLen;
      if (Math.hypot(ex, ez) > (profile.radius ?? 80) * 0.92) continue;
      const clearsSquares = squares.every((sq) => (
        Math.hypot(mx - sq.x, mz - sq.z) > sq.radius + 4
        && Math.hypot(ex - sq.x, ez - sq.z) > sq.radius + 4
      ));
      if (!clearsSquares) continue;
      if (typeof isBuildable === 'function' && (!isBuildable(mx + nx * 6, mz + nz * 6) || !isBuildable(ex, ez))) continue;
      alleys.push({
        kind: 'alley',
        width: ALLEY_WIDTH,
        points: [[mx, mz], [mx + nx * alleyLen * 0.5, mz + nz * alleyLen * 0.5], [ex, ez]],
      });
      break;
    }
  }
  return alleys;
}
