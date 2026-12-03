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
const CORRIDOR_SAMPLE_SPACING = 1;

function segmentDistanceSquared(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lengthSq)) : 0;
  return (px - ax - t * dx) ** 2 + (pz - az - t * dz) ** 2;
}

function corridorBuildable(a, b, width, isBuildable) {
  if (typeof isBuildable !== 'function') return true;
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const length = Math.hypot(dx, dz);
  if (length < 1e-6) return false;
  const samples = Math.ceil(length / CORRIDOR_SAMPLE_SPACING);
  const nx = -dz / length * width / 2;
  const nz = dx / length * width / 2;
  for (let i = 0; i <= samples; i += 1) {
    const x = a[0] + dx * i / samples;
    const z = a[1] + dz * i / samples;
    for (const side of [-1, 0, 1]) {
      if (!isBuildable(x + nx * side, z + nz * side)) return false;
    }
  }
  return true;
}

function maximumGrade(points, sampleHeight) {
  let grade = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 1e-6) return Infinity;
    const samples = Math.ceil(length / CORRIDOR_SAMPLE_SPACING);
    let previous = sampleHeight(...a);
    for (let j = 1; j <= samples; j += 1) {
      const h = sampleHeight(a[0] + (b[0] - a[0]) * j / samples, a[1] + (b[1] - a[1]) * j / samples);
      if (!Number.isFinite(h) || !Number.isFinite(previous)) return Infinity;
      grade = Math.max(grade, Math.abs(h - previous) * samples / length);
      previous = h;
    }
  }
  return grade;
}

/**
 * Gently bends interior waypoints of secondary local lanes (`kind === 'lane'`)
 * along terrain contours where local slope exceeds 10%. Never moves endpoints
 * or canonical Azgaar main roads/avenues.
 */
export function contourRefineLanes(streets, sampleHeight, isBuildable) {
  if (typeof sampleHeight !== 'function') return streets;
  return streets.map((street) => {
    if (street.kind !== 'lane' || street.avenue || (street.points?.length ?? 0) < 3) return street;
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
    if (!refined.slice(1).every((point, i) => corridorBuildable(refined[i], point, street.width ?? 3.2, isBuildable))) return street;
    const previousGrade = maximumGrade(street.points, sampleHeight);
    const refinedGrade = maximumGrade(refined, sampleHeight);
    return refinedGrade < previousGrade - 1e-6 ? { ...street, points: refined } : street;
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
        segmentDistanceSquared(sq.x, sq.z, mx, mz, ex, ez) > (sq.radius + 4 + ALLEY_WIDTH / 2) ** 2
      ));
      if (!clearsSquares) continue;
      if (!corridorBuildable([mx, mz], [ex, ez], ALLEY_WIDTH, isBuildable)) continue;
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
