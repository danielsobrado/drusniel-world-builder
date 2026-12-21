// P7 projection (07-relief-reflections, "Projection"): the offset-probe slab oracle,
// archetype remapping, the light-level ratio and the portal weight. Room-local frame.
import { luminance, smoothRamp as S } from '../realismMath.js';

const PARALLEL = 1e-6;
const BOUNDS_PAD_M = 0.02;

const normalize = v => {
  const length = Math.hypot(v[0], v[1], v[2]);
  return length > 1e-12 ? v.map(c => c / length) : null;
};

/** Resolved room box expanded by .02 m. */
export function expandRoomBounds({ min, max }) {
  return { min: min.map(v => v - BOUNDS_PAD_M), max: max.map(v => v + BOUNDS_PAD_M) };
}

/**
 * Box-projected lookup direction for point P, reflected direction R and capture origin C.
 * @returns {number[]|null} null rejects (P outside, or the ray leaves before it starts)
 */
export function projectReflection(P, R, C, { min, max }) {
  if (P.some((p, i) => p < min[i] || p > max[i])) return null;
  let tNear = -Infinity;
  let tFar = Infinity;
  for (let i = 0; i < 3; i += 1) {
    if (Math.abs(R[i]) < PARALLEL) continue;
    const a = (min[i] - P[i]) / R[i];
    const b = (max[i] - P[i]) / R[i];
    tNear = Math.max(tNear, Math.min(a, b));
    tFar = Math.min(tFar, Math.max(a, b));
  }
  if (tFar < Math.max(0, tNear)) return null;
  return normalize(P.map((p, i) => p + tFar * R[i] - C[i])) ?? normalize(R);
}

/**
 * Shared archetype: remap the receiver into the source room's bounds and scale the ray by
 * sourceExtent/roomExtent per axis before projecting.
 */
export function projectArchetype(P, R, room, source) {
  const t = P.map((p, i) => (p - room.min[i]) / (room.max[i] - room.min[i]));
  const Ps = t.map((u, i) => source.min[i] + u * (source.max[i] - source.min[i]));
  const scale = R.map((r, i) => r * (source.max[i] - source.min[i]) / (room.max[i] - room.min[i]));
  const Rs = normalize(scale) ?? R;
  return projectReflection(Ps, Rs, source.capture, source);
}

/** clamp(Y(local)/max(.001, Y(bake)), .25, 2); null keeps the existing response. */
export function lightRatio(localAverage, bakeAverage) {
  if (!localAverage || !bakeAverage) return null;
  const ratio = luminance(...localAverage) / Math.max(0.001, luminance(...bakeAverage));
  return Math.min(2, Math.max(0.25, ratio));
}

/** Exponential smoothing of the ratio with a .35 s time constant. */
export function smoothRatio(previous, target, dtSeconds, tau = 0.35) {
  if (previous === null || previous === undefined) return target;
  return previous + (target - previous) * (1 - Math.exp(-Math.max(0, dtSeconds) / tau));
}

/** The five floor-height sample points: centre and four quarter points at capture height. */
export function averageLightPoints({ min, max }, captureHeightM) {
  const at = (u, v) => [min[0] + u * (max[0] - min[0]), min[1] + captureHeightM, min[2] + v * (max[2] - min[2])];
  return [at(0.5, 0.5), at(0.25, 0.25), at(0.75, 0.25), at(0.25, 0.75), at(0.75, 0.75)];
}

/**
 * Portal weight: visible fraction of a 3×3 aperture grid times proximity, zero on a
 * closed door or when the reflected ray's first outward hit misses the opening.
 */
export function portalWeight({ visibleSamples, totalSamples = 9, distanceM, closed = false, outwardHitInAperture = true }) {
  if (closed || !outwardHitInAperture) return 0;
  return (visibleSamples / totalSamples) * (1 - S(0.1, 1.5, distanceM));
}

/** Local and adjoining radiance by the portal weight; Fresnel is applied once afterwards. */
export function blendPortal(local, adjoining, w) {
  return local.map((l, c) => l + (adjoining[c] - l) * w);
}

/** SSR replaces only its trusted share. */
export function mixScreenSpace(environment, ssr, confidence, valid = true) {
  const k = valid ? Math.min(1, Math.max(0, confidence)) : 0;
  return environment.map((e, c) => e + (ssr[c] - e) * k);
}

/** Capture camera height: min(1.5 m, .55 × room height) above the floor. */
export function captureHeight(roomHeightM) {
  return Math.min(1.5, 0.55 * roomHeightM);
}

/**
 * Capture centre: the floor centre, else the nearest unobstructed .25 m grid centre
 * (ties by x then z), else null (retain the old response).
 * @param {(x: number, z: number) => boolean} free
 */
export function captureCentre({ min, max }, free) {
  const cx = (min[0] + max[0]) / 2;
  const cz = (min[2] + max[2]) / 2;
  if (free(cx, cz)) return [cx, cz];
  let best = null;
  for (let x = min[0] + 0.125; x < max[0]; x += 0.25) {
    for (let z = min[2] + 0.125; z < max[2]; z += 0.25) {
      if (!free(x, z)) continue;
      const d = (x - cx) ** 2 + (z - cz) ** 2;
      if (!best || d < best.d - 1e-12 || (Math.abs(d - best.d) <= 1e-12 && (x < best.x || (x === best.x && z < best.z)))) best = { x, z, d };
    }
  }
  return best ? [best.x, best.z] : null;
}
