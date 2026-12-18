import { float, max, min, mix, smoothstep, vec3 } from 'three/tsl';

/**
 * Canopy-coloured sky fill (plan V01): the existing sky irradiance S, before it meets a
 * surface's albedo, leans toward the local canopy's leaf colour C with luminance kept and
 * every channel's shift capped. A pure numeric reference and a matching TSL graph; the
 * graph is built only when V01 is enabled.
 *
 *   w     = share · smoothstep(minCanopy, fullCanopy, c) · smoothstep(0, 0.25, sunY)
 *           · mix(1, overcastScale, overcast) · (1 − snow) · outdoor
 *   ratio = clamp(C / max(Y(C), 1e-5), 0.25, 2)
 *   T     = S · mix(1, ratio, w), rescaled to Y(S)
 *   d     = max over channels of |T − S| / max(S, 1e-5)
 *   out   = mix(S, T, min(1, maxChannelShift / max(d, 1e-5)))
 *
 * S comes back unchanged for invalid input, no light, no canopy or a missing palette (C = 0).
 */
export const LUMA = Object.freeze([0.2126, 0.7152, 0.0722]);
const EPSILON = 1e-5;

const luma = v => v[0] * LUMA[0] + v[1] * LUMA[1] + v[2] * LUMA[2];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const finite = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

/** Coupling weight w for plain numbers. */
export function canopyFillWeightCpu({ canopy, sunY, overcast = 0, snow = 0, outdoor = 1 }, sky) {
  return sky.share * smooth(sky.minCanopy, sky.fullCanopy, canopy) * smooth(0, 0.25, sunY)
    * (1 + (sky.overcastScale - 1) * overcast) * (1 - snow) * outdoor;
}

/**
 * @param {number[]} S linear sky irradiance [r, g, b]
 * @param {number[]} C linear canopy reflectance [r, g, b] (zero when the palette is missing)
 * @param {{canopy: number, sunY: number, overcast?: number, snow?: number, outdoor?: number}} context
 * @param {{share: number, minCanopy: number, fullCanopy: number, maxChannelShift: number, overcastScale: number}} sky
 */
export function canopyFilterCpu(S, C, context, sky) {
  if (!finite(S) || !finite(C) || ![context.canopy, context.sunY].every(Number.isFinite)) return S;
  const yS = luma(S), yC = luma(C);
  if (!(yS > 0) || !(yC > 0)) return S;
  const w = canopyFillWeightCpu(context, sky);
  if (!(w > 0)) return S;
  const ratio = C.map(c => clamp(c / Math.max(yC, EPSILON), 0.25, 2));
  let T = S.map((s, i) => s * (1 + (ratio[i] - 1) * w));
  const scale = yS / Math.max(luma(T), EPSILON);
  T = T.map(t => t * scale);
  const d = Math.max(...T.map((t, i) => Math.abs(t - S[i]) / Math.max(S[i], EPSILON)));
  const k = Math.min(1, sky.maxChannelShift / Math.max(d, EPSILON));
  return S.map((s, i) => s + (T[i] - s) * k);
}

/**
 * TSL twin of `canopyFilterCpu`.
 * @param {object} S vec3 sky irradiance node
 * @param {object} C vec3 canopy reflectance node (from the WSC companion)
 * @param {{canopy: object, sunY: object, overcast: object, snow: object, outdoor: object}} context float nodes
 * @param {{share: object, minCanopy: object, fullCanopy: object, maxChannelShift: object, overcastScale: object}} sky uniforms
 */
export function canopyFilter(S, C, context, sky) {
  const lumaVec = vec3(...LUMA);
  const yS = S.dot(lumaVec), yC = C.dot(lumaVec);
  const w = sky.share.mul(smoothstep(sky.minCanopy, sky.fullCanopy, context.canopy))
    .mul(smoothstep(0, 0.25, context.sunY))
    .mul(mix(float(1), sky.overcastScale, context.overcast))
    .mul(float(1).sub(context.snow)).mul(context.outdoor)
    // No light or no palette: no coupling (the CPU reference returns S).
    .mul(yS.greaterThan(0).select(float(1), float(0))).mul(yC.greaterThan(0).select(float(1), float(0)));
  const ratio = C.div(max(yC, EPSILON)).clamp(0.25, 2);
  const raw = S.mul(mix(vec3(1), ratio, w));
  const T = raw.mul(yS.div(max(raw.dot(lumaVec), EPSILON)));
  const rel = T.sub(S).abs().div(max(S, vec3(EPSILON)));
  const d = max(max(rel.x, rel.y), rel.z);
  return mix(S, T, min(float(1), sky.maxChannelShift.div(max(d, EPSILON))));
}
