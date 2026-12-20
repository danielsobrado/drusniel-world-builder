// P2 CPU reference (docs/plans/visual-realism/03-surface-shading-2026-12-20.md): the
// equations the TSL nodes in realismSurfaceNodes.js mirror. float64; tests compare both.
import { untileFrameOffset } from '../../../editor/world/settlements/paving/pavingUntiling.js';
import { mix, sat, smoothRamp } from '../realismMath.js';

/** Mip level for a width-N texture at rho cycles per pixel. */
export function mipLod(rho, width) {
  return Math.min(Math.log2(width), Math.max(0, Math.log2(width * Math.max(rho, 1e-8))));
}

/** Structural detail weight for repeat P (m) at footprint F (m/pixel): 1-S(a,b,F/P). */
export function footprintWeight(footprintM, repeatM, range) {
  return 1 - smoothRamp(range[0], range[1], footprintM / repeatM);
}

/** Fine 8× detail on untextured stone, wood and soil: fades with footprint and distance. */
export function fineDetailWeight(footprintM, repeatM, distanceM, fine, range) {
  return fine.weight * (1 - smoothRamp(range[0], range[1], fine.frequency * footprintM / repeatM))
    * (1 - smoothRamp(fine.distanceRange[0], fine.distanceRange[1], distanceM));
}

/** Macro pigment from 24 m and 7 m world noise in [0,1] (default .5 → 1). */
export function macroFactor(n24, n7, macro) {
  return 1 + macro.largeGain * (n24 - 0.5) + macro.smallGain * (n7 - 0.5);
}

/** Linear albedo: clamp(host*macro*mix(1,gain,w),0,1) per channel. */
export function composeAlbedo(host, macro, gain, weight) {
  const scale = macro * mix(1, gain, weight);
  return host.map(c => sat(c * scale));
}

/** Authored roughness takes w of the recipe's deviation from its dry value; otherwise R itself. */
export function composeRoughness(hostR, R, rowR, weight) {
  if (hostR === null || hostR === undefined) return R;
  return Math.min(1, Math.max(0.045, hostR + weight * (R - rowR)));
}

/** Coincident cavities: the deeper of the two occlusions, applied once. */
export function composeOcclusion(hostAO, AO) {
  return Math.min(hostAO, AO);
}

/** Two-copy frames: index from the macro noises, consecutive R2 offsets, height-aware weight. */
export function twoCopyFrames(n24, n7, twoCopy) {
  const x = twoCopy.frames * sat(n24 * twoCopy.largeShare + n7 * (1 - twoCopy.largeShare));
  const a = Math.floor(x);
  return { x, a, b: a + 1, offsetA: untileFrameOffset(a), offsetB: untileFrameOffset(a + 1), s: smoothRamp(0, 1, x - a) };
}

export function twoCopyWeight(s, H0, H1, twoCopy) {
  return sat(s + twoCopy.heightBias * (H1 - H0) * 4 * s * (1 - s));
}

function normalize(v) {
  const length = Math.hypot(v[0], v[1], v[2]);
  return length > 1e-6 ? [v[0] / length, v[1] / length, v[2] / length] : null;
}

function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** Projection frame for axis i (0 X, 1 Y, 2 Z): N the signed axis toward Ng, T +Z,+X,+X, B=N×T. */
export function projectionBasis(axis, ng) {
  const N = [0, 0, 0];
  N[axis] = ng[axis] < 0 ? -1 : 1;
  const T = axis === 0 ? [0, 0, 1] : [1, 0, 0];
  return { N, T, B: cross(N, T) };
}

/** Axis whose plane a face is projected on: the largest |Ng| component (ties to X, then Y). */
export function dominantAxis(ng) {
  const [x, y, z] = ng.map(Math.abs);
  if (x >= y && x >= z) return 0;
  return y >= z ? 1 : 2;
}

/** Projected coordinates (repeats) of a world point on one axis plane. */
export function projectPoint(point, basis, repeatM) {
  const dot = v => point[0] * v[0] + point[1] * v[1] + point[2] * v[2];
  return [dot(basis.T) / repeatM, dot(basis.B) / repeatM];
}

/** Orthogonal projection weights wi = |Ng_i|^4 / Σ|Ng|^4. */
export function triplanarWeights(ng) {
  const p = ng.map(c => c ** 4);
  const sum = p[0] + p[1] + p[2];
  return p.map(c => c / sum);
}

/**
 * Blend three projected tangent normals: each one's perturbation relative to its N,
 * added to Ng by weight and renormalized. Flat inputs return Ng.
 */
export function blendProjectedNormal(ng, tangentNormals) {
  const w = triplanarWeights(ng);
  const out = [...ng];
  for (let axis = 0; axis < 3; axis += 1) {
    const { T, B } = projectionBasis(axis, ng);
    const [x, y] = tangentNormals[axis];
    for (let c = 0; c < 3; c += 1) out[c] += w[axis] * (T[c] * x + B[c] * y);
  }
  return normalize(out) ?? [...ng];
}

/** Reoriented composition of a detail normal over a base in one tangent frame. */
export function composeDetailNormal(base, detail) {
  const t = [base[0], base[1], base[2] + 1];
  const u = [-detail[0], -detail[1], detail[2]];
  const d = (t[0] * u[0] + t[1] * u[1] + t[2] * u[2]) / Math.max(t[2], 1e-5);
  return normalize([t[0] * d - u[0], t[1] * d - u[1], t[2] * d - u[2]]) ?? [0, 0, 1];
}

/** Attenuate a tangent normal: normalize(w*xy, z). */
export function attenuateNormal(n, weight) {
  return normalize([n[0] * weight, n[1] * weight, n[2]]) ?? [0, 0, 1];
}

/** CPU mirror of filterSpecularRoughness. */
export function filterRoughnessReference(r, dx, dy) {
  const variance = Math.min(0.12, 0.15 * (dx[0] ** 2 + dx[1] ** 2 + dx[2] ** 2 + dy[0] ** 2 + dy[1] ** 2 + dy[2] ** 2));
  return Math.min(1, sat(r) ** 4 + variance) ** 0.25;
}

/** Detail weight by screen height in pixels: S(a,b,h). */
export function screenHeightWeight(heightPx, range) {
  return smoothRamp(range[0], range[1], heightPx);
}
