import * as THREE from 'three/webgpu';
import { float, oneMinus, vec3 } from 'three/tsl';
import { vegetationSoilPigment } from '../stylized/forest/vegetationSoilPigment.js';

/**
 * Vegetation response V05 on baked and medium terrain: the same pigment step the near
 * terrain shader and the WSC CPU reference lay (`forest/vegetationSoilPigment.js`), from the
 * bake's own weights, so the soil keeps its plant and litter tint past the near window.
 *
 * The bake carries no litter-island mask, so litter takes the mask's mean
 * (`BAKED_LITTER_MEAN`): the far floor reads as the near floor's average, not its pattern.
 * Paths (dirt), bare rock and snow keep their colour: `free = (1-dirt)(1-rock)(1-snow)`.
 * Returns the colour unchanged while V05 is off.
 */
export const BAKED_LITTER_MEAN = 0.5;

function colorNode(hex) {
  const color = new THREE.Color(hex);
  return vec3(color.r, color.g, color.b);
}

export function applyBakedSoilPigment(color, { weights, canopy, forestFloor = {} }) {
  const free = oneMinus(weights.g).mul(oneMinus(weights.b)).mul(oneMinus(weights.a));
  const soil = vegetationSoilPigment(color, {
    coverage: weights.r,
    canopy,
    litter: float(BAKED_LITTER_MEAN),
    free,
    body: colorNode(forestFloor.groundCoreColor ?? '#273c25'),
    litterColor: colorNode(forestFloor.litterColor ?? '#5c4a30'),
  }, 'terrain-baked');
  return soil ?? color;
}
