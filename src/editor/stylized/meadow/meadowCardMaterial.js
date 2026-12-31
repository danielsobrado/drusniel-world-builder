import { MEADOW_FORMS } from './meadowBotany.js';
import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  abs,
  cameraPosition,
  cameraViewMatrix,
  cos,
  float,
  mix,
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

import { applyFoliageReactiveResponse } from '../forest/foliageReactive.js';
import { assignGrassMaterialData } from '../../../render/postprocessing/PostProcessingMaterialData.js';
import { applyJungleMist } from '../ambient/jungleMistOutput.js';
import { applyCloudShadow } from '../CloudShadow.js';
import { applyCanopyGatedLeafShadowTransmittance } from '../forest/understoryShadowTransmittance.js';
import { cutoutFringe, foliageCutoutEdgeEnabled, foliageFringeLight, groundAirEmission, groundCanopySkyTint, groundFillLight, leafSkyFillShare } from '../forest/foliageLight.js';
import { spellLightIrradiance, spellWorldEnabled } from '../../vfx/render/SpellWorldLight.js';
import { sampleWorldWindCanonical, windExposure, worldWindUniforms } from '../../weather/wind/worldWindState.js';
import { meadowInstance } from './meadowBladeShape.js';
import { applyHandoff, applyPublicationFade, publicationCoverage } from './meadowFade.js';
import { meadowGrowthNodes } from './meadowGrowthNodes.js';
import { meadowPigment } from './meadowPigment.js';
import { meadowWetCoat } from './meadowWetness.js';
import { applyMeadowSun, createMeadowFoliageMaterial } from './meadowFoliageMaterial.js';
import { meadowWindFrontNodes } from './meadowWindNodes.js';

const ATLAS_CELL = vec2(1 / Object.keys(MEADOW_FORMS).length, 1 / 4);
const ATLAS_INSET = 4 / 128;

/** Finish retiring non-prefix cards before a tile can switch to its sparse buffer. */
export function meadowCardScale(rank, distance, sparse) {
  if (!sparse || sparse.total <= sparse.count) return float(1);
  const progress = smoothstep(sparse.start * 0.6, sparse.start, distance);
  const order = rank.sub(sparse.count).div(sparse.total - sparse.count);
  const retire = smoothstep(order.mul(0.75), order.mul(0.75).add(0.25), progress);
  return rank.lessThan(sparse.count).select(float(1), retire.oneMinus());
}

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
 * @param {THREE.Texture} options.atlas meadow-grass-cards.webp
 */
export function createMeadowCardMaterial({ uniforms, tuning, config, atlas }) {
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
      const accent = profile.plant.shape.greaterThan(3.5).select(MEADOW_FORMS.strap,
        profile.plant.shape.greaterThan(1.5).select(MEADOW_FORMS.ridge,
          profile.plant.shape.lessThan(0.5).select(MEADOW_FORMS.folded, MEADOW_FORMS.reed)));
      cardPlant.assign(profile.plant.shape.equal(profile.primaryShape).select(profile.form, accent));
      const scale = meadowCardScale(card.rank, dist, uniforms.sparseCards);
      // The clump is whichever plant grows at its foot (the blades' accents).
      // Cards rise out of the stand across their incoming range rather than
      // arriving at full height: the dissolve alone shows as a moving ring.
      const arrival = smoothstep(uniforms.cardFadeIn.x, uniforms.cardFadeIn.y, card.base.xz.sub(cameraPosition.xz).length());
      const height = profile.height.mul(card.strength).mul(profile.plant.height).mul(mix(0.4, 1, arrival));
      const width = uniforms.cardWidth.mul(sqrt(card.strength)).mul(scale);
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
  const variant = card.cell.mod(4);
  const atlasUv = uv().mul(1 - 2 * ATLAS_INSET).add(ATLAS_INSET)
    .add(vec2(cardPlant, variant)).mul(ATLAS_CELL);
  material.opacityNode = texture(atlas, atlasUv).a;
  material.alphaTest = ALPHA_TEST;
  material.transparent = false;

  const { pigment, canopy, color: dryAlbedo, height, dryness } = meadowPigment({ uniforms, tuning, config, blade: card, melted: true });
  // Far cards hand over to the terrain: they must wet with it or a dry band shows in rain.
  const wet = meadowWetCoat(dryAlbedo, canopy, config, 0.9);
  const albedo = wet.color;
  material.roughnessNode = wet.roughness;
  material.colorNode = albedo;
  material.normalNode = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz.normalize();
  // Gust fronts rolling across the far meadow, as the blades' sheen: shading moves,
  // the alpha cut does not.
  const wind = sampleWorldWindCanonical(card.canonical);
  const { pressure } = meadowWindFrontNodes(card, uniforms, tuning, wind);
  const exposure = windExposure(card.canonical, wind.direction, { canonical: true, family: 'meadowCard', field: wind });
  const wave = pressure.clamp(0, 1).mul(wind.envelope.clamp(0, 2).mul(0.5));
  const gust = (exposure ? wave.mul(exposure).min(1) : wave).toVarying('meadowCardGust');
  const skySheen = applyMeadowSun(material, {
    uniforms, tuning, pigment, height, gust, exposure: height.mul(0.85), dryness, family: 'meadowCard',
  });
  // V01: blades' own sky term and the floor fill take one canopy tint (null while off).
  const canopyTint = groundCanopySkyTint(canopy, 'meadowCard');
  const floorFill = groundFillLight(albedo, canopy, { family: 'meadowCard', tint: canopyTint });
  const emissive = albedo.mul(canopyTint ? uniforms.skyColor.mul(canopyTint) : uniforms.skyColor).mul(uniforms.appearance.fill).mul(leafSkyFillShare)
    .add(floorFill)
    .add(groundAirEmission(config.sky?.groundAir ?? 1).toVarying('meadowCardAir'))
    .add(skySheen);
  material.emissiveNode = spellWorldEnabled
    ? emissive.add(albedo.mul(spellLightIrradiance(positionWorld, vec3(0, 1, 0))))
    : emissive;
  if (foliageCutoutEdgeEnabled()) {
    const fringe = cutoutFringe(material.opacityNode, ALPHA_TEST).mul(0.35);
    material.colorNode = albedo.mul(fringe.oneMinus());
    material.emissiveNode = material.emissiveNode.add(foliageFringeLight(fringe));
  }

  applyHandoff(material, { base: card.base, fadeIn: uniforms.cardFadeIn, fadeOut: uniforms.farFade });
  const coverage = publicationCoverage(card, uniforms.time);
  applyPublicationFade(material, { coverage });
  // Under the crowns the grass takes the floor's leaf-filtered sun (terrainMaterial.js).
  applyCanopyGatedLeafShadowTransmittance(material, { canopy }, null, {
    family: 'meadowCard', receiverHeight: positionWorld.y.sub(card.base.y),
  });
  applyCloudShadow(material, config.sky, { cacheNoise: true });
  applyJungleMist(material, config.ambientEffects);
  // Far cutouts have fixed geometry. Only the publication fade changes their coverage.
  return applyFoliageReactiveResponse(assignGrassMaterialData(material), 'grass', { amplitudeMetres: 0, coverage });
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
