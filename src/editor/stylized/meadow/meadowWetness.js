import { float } from 'three/tsl';

import { resolveSurfaceWetnessConfig } from '../../weather/surfaceWetnessConfig.js';
import { createRainWetnessShading } from '../RainWetnessShading.js';

/**
 * Rain on the meadow: the terrain's own wet coat (same field, canopy shelter and
 * darkening), so blades darken and slick with the ground they stand in. Dry blades
 * on rain-dark soil read as pasted on, and their feet, matched to the dry ground
 * albedo, stood pale against it.
 *
 * @param {Node} albedo the blade colour
 * @param {Node} canopy 0..1 WSC canopy over the blade (the terrain's shelter input)
 * @param {object} config stylizedSurface
 * @param {number} roughness the material's dry roughness
 * @returns {{ color: Node, roughness: Node }}
 */
export function meadowWetCoat(albedo, canopy, config, roughness) {
  return createRainWetnessShading({ snow: float(0), canopy, config: resolveSurfaceWetnessConfig(config.wetness) })
    .apply(albedo, float(roughness));
}
