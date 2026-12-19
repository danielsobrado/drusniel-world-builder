import * as THREE from 'three/webgpu';
import {
  cameraPosition,
  cameraViewMatrix,
  mix,
  positionWorld,
  smoothstep,
  vec4,
  varyingProperty,
} from 'three/tsl';

import { assignGrassMaterialData } from '../../../render/postprocessing/PostProcessingMaterialData.js';
import { applyJungleMist } from '../ambient/jungleMistOutput.js';
import { applyCloudShadow } from '../CloudShadow.js';
import { applyCanopyGatedLeafShadowTransmittance } from '../forest/understoryShadowTransmittance.js';
import { groundAirEmission, groundCanopySkyTint, groundFillLight, leafSkyFillShare } from '../forest/foliageLight.js';
import { spellLightIrradiance, spellWorldEnabled } from '../../vfx/render/SpellWorldLight.js';
import { meadowBladeDetail, meadowBladeRelief } from './meadowBladeForm.js';
import { createMeadowBladePosition, meadowInstance } from './meadowBladeShape.js';
import { applyHandoff, applyPublicationFade, publicationCoverage } from './meadowFade.js';
import { meadowPigment } from './meadowPigment.js';
import { meadowWetCoat } from './meadowWetness.js';
import { applyMeadowSun, createMeadowFoliageMaterial } from './meadowFoliageMaterial.js';
import { applyFoliageReactiveResponse } from '../forest/foliageReactive.js';
export { meadowBladeWorldNormal } from './meadowBladeNormals.js';

const BLADE_ROUGHNESS = 0.78;

/**
 * One material for every band's batch.
 *
 * @param {object} options
 * @param {object} options.uniforms createMeadowUniforms()
 * @param {object} options.tuning GrassTuning uniforms
 * @param {object} options.config stylizedSurface
 * @param {number} options.bandCount bands that retire stems
 * @param {boolean} [options.handoff] dissolve into the far cards past uniforms.handoff
 * @param {number} options.tileSize metres
 */
export function createMeadowBladeMaterial({
  uniforms, tuning, config, bandCount = 4, handoff = false, tileSize,
}) {
  // Use MeshStandardNodeMaterial (matching terrainMaterial.js) so blades receive the
  // exact same `scene.environment` IBL sky fill under overcast clouds, rain, and canopy
  // shade instead of plunging dark relative to Standard terrain (WSC PR 3).
  const material = createMeadowFoliageMaterial({
    metalness: 0,
    roughness: BLADE_ROUGHNESS,
    side: THREE.DoubleSide,
  });
  material.name = 'meadow-grass-blades';
  // Shadow receivers interpolate positionWorld so these varying assignments stay in the vertex stage.
  const bentNormal = varyingProperty('vec3', 'meadowBentNormal');
  const side = varyingProperty('float', 'meadowBladeSide');
  const gust = varyingProperty('float', 'meadowGust');
  const profileHeight = varyingProperty('float', 'meadowProfileHeight');
  const position = createMeadowBladePosition({
    uniforms, tuning, config, bandCount, tileSize,
    interaction: uniforms.interaction, normalOutput: bentNormal, sideOutput: side, gustOutput: gust, heightOutput: profileHeight,
  });
  material.positionNode = position;

  const blade = meadowInstance(uniforms.origin, { clumped: uniforms.clumped });
  const { pigment, rootShade, canopy, color: dryAlbedo, height, dryness } = meadowPigment({
    uniforms, tuning, config, blade, marks: true, height: profileHeight,
  });
  const wet = meadowWetCoat(dryAlbedo, canopy, config, BLADE_ROUGHNESS);
  const albedo = wet.color;
  material.roughnessNode = wet.roughness;

  // Deformation-aware shading uses the normal computed with the vertex position.
  // Interpolation adds no second wind, tuft or interaction-map evaluation.
  const worldNormal = bentNormal.normalize();
  material.normalNode = cameraViewMatrix.mul(vec4(worldNormal, 0)).xyz.normalize();
  const detailReach = meadowBladeDetail(cameraPosition.xz.distance(blade.base.xz)).toVarying('meadowBladeDetailReach');
  material.colorNode = albedo.mul(meadowBladeRelief(side, height, detailReach, uniforms.appearance.bladeRelief));

  // Sun through the thin tip, carrying the blade's own colour, and a small shared
  // fill so roots and terrain stay together without bleaching the field.
  const skySheen = applyMeadowSun(material, {
    uniforms, tuning, pigment, height, gust, exposure: smoothstep(0.18, 0.95, height), dryness, family: 'meadowBlade',
  });
  // V01: blades' own sky term and the floor fill take one canopy tint (null while off).
  const canopyTint = groundCanopySkyTint(canopy, 'meadowBlade');
  const floorFill = groundFillLight(albedo, canopy, { family: 'meadowBlade', tint: canopyTint });
  const emissive = albedo.mul(canopyTint ? uniforms.skyColor.mul(canopyTint) : uniforms.skyColor).mul(uniforms.appearance.fill).mul(leafSkyFillShare).mul(mix(0.75, 1, rootShade))
    .add(floorFill)
    .add(groundAirEmission(config.sky?.groundAir ?? 1).toVarying('meadowBladeAir'))
    .add(skySheen);
  // A spell's light warming the meadow round it (one uniform light, no scene light).
  // Evaluated per vertex: blades are thin, and the meadow's overdraw makes a
  // per-fragment term cost far more than it shows.
  material.emissiveNode = spellWorldEnabled
    ? emissive.add(albedo.mul(spellLightIrradiance(positionWorld, worldNormal).toVarying('meadowSpellLight')))
    : emissive;

  if (handoff) applyHandoff(material, { base: blade.base, fadeIn: null, fadeOut: uniforms.handoff });
  const coverage = publicationCoverage(blade, uniforms.time);
  applyPublicationFade(material, { coverage });
  // Under the crowns the grass takes the floor's leaf-filtered sun (terrainMaterial.js).
  // V02 projects from the blade's real height: the deformed point minus its transformed root.
  applyCanopyGatedLeafShadowTransmittance(material, { canopy }, null, {
    family: 'meadowBlade', receiverHeight: positionWorld.y.sub(blade.base.y),
  });
  applyCloudShadow(material, config.sky, { cacheNoise: true });
  applyJungleMist(material, config.ambientEffects);
  return applyFoliageReactiveResponse(assignGrassMaterialData(material), 'grass', { coverage });
}
