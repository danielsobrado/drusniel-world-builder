// P4 lighting equation (05-light-transport, "Lighting equation"): the transfer scales
// the existing sky fill and ground bounce, a built receiver's ground takes the hue of
// its surroundings at constant luminance, and environment specular is occluded once.
import { luminance, mix, sat } from '../realismMath.js';

const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function directionGain(N, B) {
  const h = sat(0.5 + 0.5 * dot3(N, B));
  const h0 = sat(0.5 + 0.5 * N[1]);
  return Math.min(1.2, Math.max(0.75, (0.25 + 0.75 * h) / (0.25 + 0.75 * h0)));
}

/**
 * @param {number[]} Fsky existing sky fill after canopy and contact
 * @param {number[]} G existing ground bounce
 * @param {{ open: number, B: number[], V: number }} transfer
 * @param {number} v WSC border validity × transfer confidence
 * @param {number[]|null} wallColour mean first-hit albedo, built receivers only
 */
export function applyAmbientTransfer(Fsky, G, N, transfer, v, wallColour = null) {
  const skyScale = mix(1, transfer.V * directionGain(N, transfer.B), v);
  const groundScale = mix(1, 0.55 + 0.45 * transfer.open, v);
  const sky = Fsky.map(c => c * skyScale);
  let ground = G.map(c => c * groundScale);
  if (wallColour) ground = transferHue(ground, wallColour, 0.2 * v * (1 - transfer.open));
  return { sky, ground };
}

/** mix(ground, C*Y(ground)/Y(C), k): hue from C at the ground's luminance. */
export function transferHue(ground, C, k) {
  const yC = luminance(...C);
  if (!(yC > 0) || k <= 0) return ground;
  const yG = luminance(...ground);
  return ground.map((g, i) => mix(g, C[i] * yG / yC, k));
}

/** Specular occlusion from material AO, n·v and perceptual roughness. */
export function specularOcclusion(materialAO, nv, roughness) {
  const a = sat(materialAO);
  return sat(Math.pow(sat(nv) + a, Math.pow(2, -16 * roughness - 1)) - 1 + a);
}

/** Extra environment scale on manually lit outdoor surfaces. */
export function manualSpecularScale(open, v, roughness) {
  return mix(1, 0.35 + 0.65 * open, v * roughness);
}
