import { vegetationResponseEnabled, vegetationResponseSettings, markVegetationResponseConsumer } from './vegetationResponse.js';

/**
 * Vegetation response V07: calibrate biome ramps (docs/plans/vegetation/vegetation-lighting-and-motion-2026-12-18.md).
 *
 * For a vegetated biome without an authored `vegetationRamp`, each green palette stop
 * leans toward the biome's resolved body (its `canopy` colour, or the linear midpoint of
 * its resolved shadow and sun stops) by `bodyShare`, keeps its original luminance (the
 * same Rec. 709 luminance V01 normalizes by), changes its linear saturation by at most
 * `saturationLimit` (blending back toward the original) and fades out with the biome's
 * ground snow, reaching zero at `snowFade`. Authored ramps, non-green stops and biomes
 * with no canopy grade keep their colours. Applied before seasonal pigment and coats.
 *
 * Linear RGB arrays throughout, built at material creation, never per frame.
 */
const LUMA = [0.2126, 0.7152, 0.0722];
const unit = value => Math.min(1, Math.max(0, value));
const lerp3 = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t);

export const luminance = rgb => rgb[0] * LUMA[0] + rgb[1] * LUMA[1] + rgb[2] * LUMA[2];
export const saturation = (rgb) => {
  const high = Math.max(...rgb);
  return (high - Math.min(...rgb)) / Math.max(high, 1e-5);
};

/** CPU mirror of `authoredGreenMask` at its midpoint: green clearly leads red and blue. */
export function isGreenStop(rgb) {
  return (rgb[1] - Math.max(rgb[0] * 0.9, rgb[2] * 1.25)) / Math.max(rgb[1], 0.001) > 0.085;
}

/**
 * One stop, calibrated. `palette` is the `palette` group of the vegetation response.
 * @returns {number[]} linear RGB
 */
export function calibratePaletteStop(stop, body, palette, { snow = 0 } = {}) {
  if (!isGreenStop(stop)) return stop.slice();
  const fade = 1 - unit(snow / Math.max(palette.snowFade, 1e-5));
  if (!(fade > 0) || !(palette.bodyShare > 0)) return stop.slice();
  let leaned = lerp3(stop, body, palette.bodyShare * fade);
  const target = luminance(stop), current = luminance(leaned);
  if (current > 1e-6) leaned = leaned.map(value => value * target / current);
  const original = saturation(stop);
  if (Math.abs(saturation(leaned) - original) > palette.saturationLimit) {
    // Blend back toward the original until the change is within the limit (bounded bisection).
    let low = 0, high = 1;
    for (let i = 0; i < 16; i++) {
      const mid = (low + high) / 2;
      if (Math.abs(saturation(lerp3(stop, leaned, mid)) - original) > palette.saturationLimit) high = mid;
      else low = mid;
    }
    leaned = lerp3(stop, leaned, low);
  }
  return leaned.map(value => Math.max(0, value));
}

/**
 * Applies V07 to a resolved understory palette in place (THREE.Color stops), or leaves it
 * untouched while V07 is off or for a biome that keeps its authored look.
 *
 * @param {{base: object, tip: object}} stops THREE.Color, linear
 * @param {{shadow: object, light: object, canopy: object|null, authoredRamp: boolean, graded: boolean, snow: number}} biome
 */
export function applyBiomePaletteResponse(stops, biome) {
  if (!vegetationResponseEnabled('V07') || biome.authoredRamp || !biome.graded) return stops;
  markVegetationResponseConsumer('V07', 'understoryPalette');
  const palette = vegetationResponseSettings().palette;
  const body = biome.canopy
    ? [biome.canopy.r, biome.canopy.g, biome.canopy.b]
    : lerp3([biome.shadow.r, biome.shadow.g, biome.shadow.b], [biome.light.r, biome.light.g, biome.light.b], 0.5);
  for (const stop of [stops.base, stops.tip]) {
    const [r, g, b] = calibratePaletteStop([stop.r, stop.g, stop.b], body, palette, { snow: biome.snow });
    stop.setRGB(r, g, b);
  }
  return stops;
}
