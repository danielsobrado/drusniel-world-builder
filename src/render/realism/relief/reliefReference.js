// P6 adaptive height intersection, CPU reference (07-relief-reflections, P6): family
// limits, distance/footprint weights, layer count, chart-edge guard and the bracketed
// march with bisection. The TSL node mirrors this; tests compare the two.
import { mix, sat, smoothRamp as S } from '../realismMath.js';

/** Maximum relief per family in millimetres; anything else gets 0 (existing normal/parallax). */
export const RELIEF_MAX_MM = Object.freeze({
  cobble: 24, dungeonFlags: 24, wallStone: 12, brick: 12, roof: 9, caveRock: 15, oldTimber: 6, bark: 6,
});

/** Eligible depth in metres: min(source relief, family maximum), 0 when ineligible. */
export function reliefDepthM(family, sourceReliefMm, { heightRange = 1, metresPerUv = [1, 1] } = {}) {
  const limit = RELIEF_MAX_MM[family] ?? 0;
  const D = Math.min(sourceReliefMm, limit) / 1000;
  if (!(D > 0) || !(heightRange > 2 / 255) || !(metresPerUv[0] > 0 && metresPerUv[1] > 0)) return 0;
  return D;
}

/**
 * Offset, projected pixels and the blend weights.
 * @param {{ Vt: number[], D: number, M: number[], F: number, d: number, edgeUv?: number[]|null, texelUv?: number }} input
 */
export function reliefWeights({ Vt, D, M, F, d, edgeUv = null, texelUv = 0 }) {
  const z = Vt[2];
  const zc = Math.max(z, 0.2);
  const offset = [Vt[0] / zc * D / M[0], Vt[1] / zc * D / M[1]];
  const px = D * Math.hypot(Vt[0], Vt[1]) / (zc * Math.max(F, 1e-6));
  let guard = S(0.12, 0.25, z) * S(0.65, 1.5, px);
  let simpleGate = S(0.12, 0.25, z);
  if (edgeUv) {
    const ratio = Math.min(...[0, 1].map(k => edgeUv[k] / (Math.abs(offset[k]) + 2 * texelUv)));
    const chart = S(1, 2, ratio);
    guard *= chart;
    simpleGate *= chart;
  }
  return {
    offset,
    px,
    guard,
    high: (1 - S(2.5, 3.5, d)) * guard,
    march: (1 - S(7, 8, d)) * guard,
    simple: (1 - S(18, 20, d)) * simpleGate,
    normalDetail: 1 - S(50, 60, d),
  };
}

/** Layer count: middle blended to near by `high`, rounded half up, capped for the tier. */
export function reliefLayers(z, high, tier = 'desktop', cap = null) {
  const zs = sat(z);
  const nearLayers = mix(12, 24, 1 - zs);
  const middle = mix(6, 12, 1 - zs);
  const layers = Math.floor(mix(middle, nearLayers, high) + 0.5);
  const tierCap = tier === 'reduced' ? 12 : 24;
  return Math.min(layers, tierCap, cap ?? Infinity);
}

export function reliefRefinements(tier = 'desktop', cap = null) {
  return Math.min(tier === 'reduced' ? 2 : 3, cap ?? Infinity);
}

/** Bound on the depth-fraction error of a bracketed unique crossing. */
export function bisectionBound(layers, refinements) {
  return 1 / (2 * layers * 2 ** refinements);
}

/**
 * The march. `height(uv)` returns normalized height in [0,1] (1 = top).
 * @returns {{ uv: number[], taps: number, tHit: number|null }}
 */
export function traceRelief(uv, { offset, simple, march }, height, layers, refinements) {
  let taps = 0;
  const depth = t => {
    taps += 1;
    return 1 - sat(height([uv[0] - t * offset[0], uv[1] - t * offset[1]]));
  };
  if (simple === 0 && march === 0) return { uv: [...uv], taps, tHit: null };
  const depth0 = depth(0);
  const uvSimple = [uv[0] - offset[0] * depth0, uv[1] - offset[1] * depth0];
  const base = [mix(uv[0], uvSimple[0], simple), mix(uv[1], uvSimple[1], simple)];
  if (march === 0) return { uv: base, taps, tHit: null };
  let tHit = 0;
  if (depth0 > 0) {
    let lo = 0;
    let hi = 1;
    for (let i = 1; i <= layers; i += 1) {
      const t = i / layers;
      if (t >= depth(t)) {
        hi = t;
        break;
      }
      lo = t;
    }
    for (let k = 0; k < refinements; k += 1) {
      const t = (lo + hi) / 2;
      if (t >= depth(t)) hi = t;
      else lo = t;
    }
    tHit = (lo + hi) / 2;
  }
  const marched = [uv[0] - offset[0] * tHit, uv[1] - offset[1] * tHit];
  return { uv: [mix(base[0], marched[0], march), mix(base[1], marched[1], march)], taps, tHit };
}
