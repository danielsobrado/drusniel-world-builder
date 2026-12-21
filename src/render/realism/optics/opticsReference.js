// P8 selective response, CPU reference (08-optics-vegetation, P8): the manual direct
// BRDF for custom-lit rooms and locations, the environment fallback, and the thin,
// sheen, coat, transmission and droplet terms. Rows come from parameters.P8.
import { mix, sat, smoothRamp as S } from '../realismMath.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const normalize = v => {
  const length = Math.hypot(v[0], v[1], v[2]);
  return length > 1e-12 ? v.map(c => c / length) : null;
};

export function fresnelSchlick(F0, cosine) {
  const k = (1 - sat(cosine)) ** 5;
  return F0.map(f => f + (1 - f) * k);
}

/**
 * Direct radiance factor for one light.
 * @param {{ N: number[], V: number[], L: number[], base: number[], roughness: number, metalness: number }} s
 * @returns {{ diffuse: number[], specular: number[], nl: number }} BRDF·nl (multiply by incident × visibility)
 */
export function manualDirect({ N, V, L, base, roughness, metalness }) {
  const zero = [0, 0, 0];
  const nlRaw = dot(N, L);
  const nl = sat(nlRaw);
  if (nl === 0) return { diffuse: zero, specular: zero, nl: 0 };
  const H = normalize([V[0] + L[0], V[1] + L[1], V[2] + L[2]]) ?? N;
  const nv = Math.max(0.001, dot(N, V));
  const nh = sat(dot(N, H));
  const vh = sat(dot(V, H));
  const r = Math.min(1, Math.max(0.045, roughness));
  const alpha = r * r;
  const a2 = alpha * alpha;
  const F0 = base.map(b => mix(0.04, b, metalness));
  const F = fresnelSchlick(F0, vh);
  const D = a2 / (Math.PI * (nh * nh * (a2 - 1) + 1) ** 2);
  const G1 = x => 2 * x / (x + Math.sqrt(a2 + (1 - a2) * x * x));
  const specScale = D * G1(nv) * G1(nl) / Math.max(4 * nv * nl, 1e-6);
  return {
    diffuse: base.map((b, c) => (1 - metalness) * (1 - F[c]) * b / Math.PI * nl),
    specular: F.map(f => f * specScale * nl),
    nl,
  };
}

/** Environment specular weight when no host response exists: (1 - .55r)·F(nv)·so. */
export function environmentFallback(F0, roughness, nv, so, gain = 0.55) {
  return fresnelSchlick(F0, nv).map(f => (1 - gain * roughness) * f * so);
}

/** Thin-object cosine on diffuse direct only. */
export function thinCosine(nDotL, row, { wrap = 0.35, scaleMm = 12 } = {}) {
  const w = row.weight * Math.exp(-row.thicknessMm / scaleMm);
  return mix(sat(nDotL), sat((nDotL + wrap) / (1 + wrap)), w);
}

/** Sheen weight with optional fibre tangent term. */
export function sheenWeight(row, nv, T = null, H = null) {
  let w = row.strength * (1 - sat(nv)) ** row.exponent;
  if (T && H) w *= Math.sqrt(Math.max(0, 1 - dot(T, H) ** 2));
  return w;
}

/** Mix the base response toward incident light tinted by the normalized base colour. */
export function applySheen(response, incident, base, w) {
  const peak = Math.max(0.001, ...base);
  return response.map((v, c) => mix(v, incident[c] * base[c] / peak, w));
}

/** Coat weight; leather's weight follows its wet film. */
export function coatWeight(row, nv, film = 1) {
  const weight = row.filmScaled ? row.weight * sat(film) : row.weight;
  return weight * (0.04 + 0.96 * (1 - sat(nv)) ** 5);
}

/** Componentwise Beer–Lambert on existing transmitted light. */
export function transmittance(absorptionPerM, thicknessM, nv) {
  return absorptionPerM.map(a => Math.exp(-a * thicknessM / Math.max(0.2, nv)));
}

/** Rain droplet weight on an existing wet coat; null without a pore mask (skip). */
export function dropletWeight(film, poreNoise, { weight = 0.1, poreRange = [0.78, 0.93] } = {}) {
  if (poreNoise === null || poreNoise === undefined) return null;
  return weight * sat(film) * S(poreRange[0], poreRange[1], poreNoise);
}
