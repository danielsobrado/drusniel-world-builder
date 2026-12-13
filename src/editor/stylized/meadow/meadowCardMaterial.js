import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  abs,
  cameraPosition,
  cameraViewMatrix,
  cos,
  dot,
  float,
  floor,
  mix,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  sin,
  smoothstep,
  sqrt,
  texture,
  uv,
  vec2,
  vec3,
  vec4,
  varyingProperty,
} from 'three/tsl';

import { assignGrassMaterialData } from '../../../render/postprocessing/PostProcessingMaterialData.js';
import { applyJungleMist } from '../ambient/jungleMistOutput.js';
import { applyCloudShadow } from '../CloudShadow.js';
import { applyCanopyGatedLeafShadowTransmittance } from '../forest/understoryShadowTransmittance.js';
import { cutoutFringe, foliageCutoutEdgeEnabled, foliageFringeLight, groundAirEmission, groundFillLight, leafSkyFillShare, leafTransmissionShare } from '../forest/foliageLight.js';
import { spellLightIrradiance, spellWorldEnabled } from '../../vfx/render/SpellWorldLight.js';
import { sampleWorldWindCanonical, worldWindUniforms } from '../../weather/wind/worldWindState.js';
import { grassGustSheenUniforms } from '../ambient/GrassGustSheen.js';
import { meadowInstance } from './meadowBladeShape.js';
import { applyHandoff, applyPublicationFade } from './meadowFade.js';
import { meadowGrowthNodes } from './meadowGrowthNodes.js';
import { meadowPigment } from './meadowPigment.js';
import { meadowWetCoat } from './meadowWetness.js';
import { createMeadowFoliageMaterial } from './meadowFoliageMaterial.js';
import { meadowWindFrontNodes } from './meadowWindNodes.js';

/** The card atlas: three silhouettes side by side, each a 2 × 2 block of clumps. */
const ATLAS_COLUMNS = 6;
const ATLAS_ROWS = 2;
/** Atlas-uv inset per cell so mip filtering never bleeds a neighbour in. */
const ATLAS_PADDING = vec2(0.01, 0.03);
const ALPHA_TEST = 0.5;
const HIDDEN = 1e9;

/**
 * The far meadow, ported from grass-test's far billboards (`FarGrassField` with
 * `GrassBladeMaterial`'s `farBillboard` path): each card stands for a clump of
 * ~180 stems, turned about its own vertical to face the camera, so the meadow
 * reaches the far distance at two triangles a clump.
 *
 * @param {object} options
 * @param {object} options.uniforms createMeadowUniforms()
 * @param {object} options.tuning GrassTuning uniforms
 * @param {object} options.config stylizedSurface
 * @param {object} options.sunDirection
 * @param {THREE.Texture} options.atlas meadow-grass-cards.webp
 */
export function createMeadowCardMaterial({ uniforms, tuning, config, sunDirection, atlas }) {
  // Match terrain and near blades' MeshStandardNodeMaterial lighting & IBL response (WSC PR 3).
  const material = createMeadowFoliageMaterial({
    metalness: 0,
    roughness: 0.9,
    side: THREE.DoubleSide,
  });
  material.name = 'meadow-grass-cards';
  const cardPlant = varyingProperty('float', 'meadowCardPlant');
  const position = Fn(() => {
    const card = meadowInstance(uniforms.origin, { cards: true });
    const r = uv().y.clamp(0, 1);
    const local = vec3(0).toVar();
    cardPlant.assign(float(0));
    If(card.strength.lessThanEqual(0), () => {
      local.assign(vec3(HIDDEN));
    });
    If(card.strength.greaterThan(0), () => {
      const delta = cameraPosition.xz.sub(card.base.xz);
      const dist = delta.length();
      const toward = dist.greaterThan(1e-4).select(delta.div(dist), vec2(0, 1));
      // Clumps stand patchier than single blades (the donor's 0.5..1.25).
      const profile = meadowGrowthNodes(uniforms,card,true);
      cardPlant.assign(profile.plant.shape.greaterThan(3.5)
        .select(float(1), profile.plant.shape.min(2)).round());
      // The clump is whichever plant grows at its foot (the blades' accents).
      // Cards rise out of the stand across their incoming range rather than
      // arriving at full height: the dissolve alone shows as a moving ring.
      const arrival = smoothstep(uniforms.cardFadeIn.x, uniforms.cardFadeIn.y, card.base.xz.sub(cameraPosition.xz).length());
      const height = profile.height.mul(card.strength).mul(profile.plant.height).mul(mix(0.4, 1, arrival));
      const width = uniforms.cardWidth.mul(sqrt(card.strength));
      local.x.assign(positionLocal.x.mul(toward.y).mul(width));
      local.z.assign(positionLocal.x.mul(toward.x.negate()).mul(width));
      local.y.assign(positionLocal.y.mul(height));
      // A standing lean with the prevailing wind only. A card is a few pixels of
      // alpha-cut edges, so any per-frame motion flips those pixels across the cut
      // and the far meadow sparkles; gusts show through the sheen below instead.
      const { prevailing, prevailingStrength, referenceStrength } = worldWindUniforms;
      const angle = tuning.windLean.mul(prevailingStrength.div(referenceStrength.max(1e-4)).clamp(0.35, 3.5))
        .mul(profile.wind).mul(2).clamp(-1.2, 1.2).mul(pow(r, 3));
      const reach = height.mul(sin(angle));
      local.x.addAssign(prevailing.x.mul(reach));
      local.z.addAssign(prevailing.y.mul(reach));
      local.y.subAssign(abs(height.mul(cos(angle).sub(1)).mul(r)));
      local.assign(local.add(card.base));
    });
    return local;
  })();
  material.positionNode = position;

  const card = meadowInstance(uniforms.origin, { cards: true });
  const variant = card.cell.sub(floor(card.cell.div(4)).mul(4));
  // The atlas has art for the three stand silhouettes only: a strap clump
  // borrows the reed's, a lance clump the broadleaf's. Chosen per card in the
  // vertex stage, so the fragment stage reads no growth tables.
  const shape = cardPlant;
  const column = shape.mul(2).add(variant.mod(2));
  const row = floor(variant.div(2));
  const cell = vec2(1 / ATLAS_COLUMNS, 1 / ATLAS_ROWS);
  const atlasUv = uv().mul(cell.sub(ATLAS_PADDING.mul(2)))
    .add(vec2(column.mul(cell.x), row.mul(cell.y)).add(ATLAS_PADDING));
  material.opacityNode = texture(atlas, atlasUv).a;
  material.alphaTest = ALPHA_TEST;
  material.transparent = false;

  const { pigment, canopy, color: dryAlbedo, height } = meadowPigment({ uniforms, tuning, config, blade: card, melted: true });
  // Far cards hand over to the terrain: they must wet with it or a dry band shows in rain.
  const wet = meadowWetCoat(dryAlbedo, canopy, config, 0.9);
  const albedo = wet.color;
  material.roughnessNode = wet.roughness;
  material.colorNode = albedo;
  material.normalNode = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz.normalize();
  const view = normalize(cameraPosition.sub(positionWorld));
  const transmission = pow(dot(view.negate(), normalize(sunDirection)).max(0), tuning.translucencyPower);
  // Gust fronts rolling across the far meadow, as the blades' sheen: shading moves,
  // the alpha cut does not.
  const wind = sampleWorldWindCanonical(card.canonical);
  const { pressure } = meadowWindFrontNodes(card, uniforms, tuning, wind);
  const gust = pressure.clamp(0, 1)
    .mul(wind.envelope.clamp(0, 2).mul(0.5)).toVarying('meadowCardGust');
  const sheen = mix(pigment, vec3(1, 1, 0.86), 0.55)
    .mul(uniforms.sunColor.add(uniforms.skyColor.mul(0.5)))
    .mul(gust).mul(height.mul(height)).mul(grassGustSheenUniforms.weight);
  const floorFill = groundFillLight(albedo, canopy);
  const emissive = pigment.mul(uniforms.sunColor).mul(transmission)
    .mul(uniforms.appearance.backlight).mul(tuning.translucencyStrength).mul(leafTransmissionShare).mul(0.85).mul(height)
    .add(albedo.mul(uniforms.skyColor).mul(uniforms.appearance.fill).mul(leafSkyFillShare))
    .add(floorFill)
    .add(groundAirEmission(config.sky?.groundAir ?? 1).toVarying('meadowCardAir'))
    .add(sheen);
  material.emissiveNode = spellWorldEnabled
    ? emissive.add(albedo.mul(spellLightIrradiance(positionWorld, vec3(0, 1, 0))))
    : emissive;
  if (foliageCutoutEdgeEnabled()) {
    const fringe = cutoutFringe(material.opacityNode, ALPHA_TEST).mul(0.35);
    material.colorNode = albedo.mul(fringe.oneMinus());
    material.emissiveNode = material.emissiveNode.add(foliageFringeLight(fringe));
  }

  applyHandoff(material, { base: card.base, fadeIn: uniforms.cardFadeIn, fadeOut: uniforms.farFade });
  applyPublicationFade(material, { instance: card, time: uniforms.time });
  // Under the crowns the grass takes the floor's leaf-filtered sun (terrainMaterial.js).
  applyCanopyGatedLeafShadowTransmittance(material, { canopy });
  applyCloudShadow(material, config.sky, { cacheNoise: true });
  applyJungleMist(material, config.ambientEffects);
  return assignGrassMaterialData(material);
}

/** The card atlas, configured as the donor's `GrassAtlas`. */
export function loadMeadowCardAtlas(url) {
  const atlas = new THREE.TextureLoader().load(url);
  atlas.colorSpace = THREE.NoColorSpace;
  atlas.flipY = true;
  atlas.wrapS = THREE.ClampToEdgeWrapping;
  atlas.wrapT = THREE.ClampToEdgeWrapping;
  atlas.generateMipmaps = true;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.magFilter = THREE.LinearFilter;
  return atlas;
}
