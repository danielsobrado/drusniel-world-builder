// TSL mirror of ambientTransfer.js and the transfer decode of skyVisibility.js. The
// receiver passes the existing sky fill and ground bounce; v = 0 returns them unchanged.
import { clamp, dot, float, max, mix, normalize, sqrt, vec3 } from 'three/tsl';

/** RGBA8 transfer texel (0–1 floats) → { open, B, V, confidence }. */
export function decodeTransferNode(texel) {
  const x = texel.y.mul(2).sub(1);
  const z = texel.z.mul(2).sub(1);
  const y = sqrt(max(float(0), float(1).sub(x.mul(x)).sub(z.mul(z))));
  const open = texel.x;
  return { open, B: normalize(vec3(x, y, z)), V: open.mul(0.82).add(0.18), confidence: texel.w };
}

export function directionGainNode(N, B) {
  const h = clamp(dot(N, B).mul(0.5).add(0.5), 0, 1);
  const h0 = clamp(N.y.mul(0.5).add(0.5), 0, 1);
  return clamp(h.mul(0.75).add(0.25).div(h0.mul(0.75).add(0.25)), 0.75, 1.2);
}

/** newSky = Fsky·mix(1, V·gain, v); newGround = G·mix(1, .55+.45·open, v). */
export function applyAmbientTransferNode(Fsky, G, N, transfer, v) {
  const skyScale = mix(float(1), transfer.V.mul(directionGainNode(N, transfer.B)), v);
  const groundScale = mix(float(1), transfer.open.mul(0.45).add(0.55), v);
  return { sky: Fsky.mul(skyScale), ground: G.mul(groundScale) };
}
