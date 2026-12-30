import { attribute } from 'three/tsl';

import { gradeTownMaterial } from '../../../../render/materials/townGrade.js';
import { surfaceCharacter } from '../../../stylized/surfaceCharacter/SurfaceCharacterConfig.js';
import { applySunGapOutdoorSolid } from '../../../stylized/forest/understoryShadowTransmittance.js';

export { TOWN_GROUND } from '../../../../render/materials/townGrade.js';

/**
 * Grade one workshop material for a settlement: the shared town grade
 * (render/materials/townGrade.js), its weathering shifted by each instance's
 * stable seed so a street of one pooled variant is not weathered alike, and scaled
 * by its own moss, grime and wear (`instanceBiomeLook.rgb`, SettlementSite).
 *
 * @param {object} material a workshop material (ProceduralWorkshopMaterials)
 * @param {string} slot its material family
 * @param {{ plastered?: boolean }} [options] whether the `mortar` family is a rendered wall
 */
export function gradeSettlementMaterial(material, slot, { plastered = true, bakedAo = false, palette = null, relief = false } = {}) {
  const { enabled, buildings } = surfaceCharacter();
  const gathered = enabled && buildings.enabled ? attribute('instanceBiomeLook', 'vec4').xyz : null;
  gradeTownMaterial(material, slot, { plastered, gathered, palette, hasRelief: relief, seed: attribute('instanceDither', 'vec3').y, bakedAoNode: bakedAo ? attribute('bakedAo', 'float') : null });
  // V02 on exterior masonry only: interiors grade through InteriorMeshes and never get it.
  applySunGapOutdoorSolid(material, 'masonry');
}
