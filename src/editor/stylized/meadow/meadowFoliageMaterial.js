import * as THREE from 'three/webgpu';
import { float, mix, smoothstep } from 'three/tsl';
import { foliageMaterialClass } from '../forest/FoliageNodeMaterial.js';
import { foliageVisualUniforms } from '../forest/FoliageVisualUniforms.js';
import { settlementDusk } from '../../world/settlements/view/SettlementDusk.js';

/** The leaves' default wrap (treeSurfaceSettings wrapDiffuse): grass rolls light past its shadow line alike. */
export const GRASS_WRAP = 0.54;

/**
 * A meadow material in the foliage light model: the same shadowed wrap diffuse as
 * crowns and shrubs (look bible rule 8), under the same lab multiplier. Transmission
 * stays 0 here: blades carry their own backlight term (meadowBladeMaterial).
 */
export function createMeadowFoliageMaterial(parameters) {
  const material = new (foliageMaterialClass(THREE.MeshStandardNodeMaterial))(parameters);
  material.foliageTransmissionNode = float(0);
  // Under the moon the wrap fades: on a whole meadow it lifted the night forest to 0.60
  // of noon (cap 0.56). Only the last of dusk, so golden hour keeps its glow.
  const night = smoothstep(0.85, 1, settlementDusk);
  material.foliageWrapDiffuseNode = float(GRASS_WRAP).mul(foliageVisualUniforms.surfaceWrap).mul(mix(1, 0.25, night));
  return material;
}
