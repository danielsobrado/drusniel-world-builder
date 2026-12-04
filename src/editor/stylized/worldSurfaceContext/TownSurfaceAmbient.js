import { float, mix, vec3 } from 'three/tsl';
import { worldSurfaceAmbient, worldSurfaceAmbientCpu } from './WorldSurfaceAmbient.js';

const LUMA = [0.2126, 0.7152, 0.0722];
const EARTH = [0.47, 0.41, 0.33];
const energy = rgb => rgb.reduce((sum, c, i) => sum + c * LUMA[i], 0);
const earthLuma = energy(EARTH);
const EARTH_HUE = EARTH.map(c => c / earthLuma);

/** Preserve luminance while changing the reflected hue, in linear RGB. */
export function townBounceHueCpu(rgb, strength) {
  const luminance = energy(rgb);
  return rgb.map((c, i) => c + (luminance * EARTH_HUE[i] - c) * strength);
}

function townBounceHue(rgb, strength) {
  return mix(rgb, vec3(...EARTH_HUE).mul(rgb.dot(vec3(...LUMA))), strength);
}

/** Rebalances the existing ambient terms rather than adding a second light source. */
export function townSurfaceAmbient(wsc, groundColor, settings, snow = float(0)) {
  const warmth = float(settings.earthTint).mul(float(1).sub(snow.clamp(0, 1)));
  const fallback = townBounceHue(groundColor, warmth);
  if (!wsc) return { skyVisibility: float(1), groundBounce: fallback };
  const reflectance = townBounceHue(wsc.albedo, warmth);
  return worldSurfaceAmbient({ ...wsc, albedo: reflectance }, fallback);
}

export function townSurfaceAmbientCpu(wsc, groundColor, settings, snow = 0) {
  const warmth = settings.earthTint * (1 - Math.max(0, Math.min(1, snow)));
  const fallback = townBounceHueCpu(groundColor, warmth);
  if (!wsc) return { skyVisibility: 1, groundBounce: fallback };
  return worldSurfaceAmbientCpu({ ...wsc, albedo: townBounceHueCpu(wsc.albedo, warmth) }, fallback);
}
