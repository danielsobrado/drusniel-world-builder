import { dot, exp, float } from 'three/tsl';

export const spectralIce = new URLSearchParams(globalThis.location?.search).get('spectralIce') !== '0';

// Convert normal thickness to path length along the ray refracted into ice.
export function icePath(thickness, normal, into) {
  return thickness.max(0).div(dot(normal, into).abs().clamp(0.5, 1));
}

export function transmission(absorption, path, scatter) {
  const extinction = absorption.max(0).add(float(scatter).clamp(0, 1));
  return exp(extinction.mul(path).negate());
}
