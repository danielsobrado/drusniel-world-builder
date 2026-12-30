import { surfaceRelief, townPigment } from './TownFinish.js';
import * as THREE from 'three/webgpu';
import { clamp, dot, float, materialAO, materialColor, materialNormal, materialRoughness, mix, normalWorld, positionGeometry, smoothstep, vec3, vertexColor } from 'three/tsl';
import { getSettlementVisualQualityConfig } from '../../config/SettlementVisualQualityConfig.js';

import { WEATHER_FAMILIES, weatherTownLayers } from './townWeathering.js';
import { blendCoat } from './surfaceLayers/PbrCoatBlend.js';
import { mossCoat } from '../../editor/stylized/surfaceCoatings/MossCoat.js';
import { TOWN_WET_FAMILIES, wetTownSurface } from './townWetness.js';
import { filterSpecularRoughness } from './specularAntialiasing.js';
import { buildingShadeEmission } from '../../editor/stylized/forest/foliageLight.js';
import { NOISE, planarNoise } from '../../editor/locations/materials/locationNoise.js';
import { TOWN_GROUND, groundTownFoundation } from './townGroundContact.js';
import { publishCoatCoverage } from '../../editor/stylized/surfaceCoatings/CoatCoverage.js';

export { TOWN_GROUND };

/**
 * One palette for a whole town — and for every workshop building, so a house
 * looks the same in the workshop, as a baked object and in a settlement.
 *
 * The style of the terrain's painted rocks, not their colours: quiet painterly
 * planes (median-softened surface sets, restrained relief), and the rocks' sky
 * fill, ground bounce and distance air (`buildingShadeEmission`). Each town keeps
 * its own palette — its culture's stone, its slate or terracotta roofs, its
 * limewash, ochre or rose render, its timber tone (SettlementProfile,
 * SettlementDressing) — so no two peoples' towns read alike.
 */

/** A multiplier per material family, in linear colour. */
const FAMILY_GRADE = Object.freeze({
  stone: [0.98, 0.96, 0.92],
  mortar: [1.0, 0.97, 0.92],
  wood: [0.98, 0.95, 0.90],
  roof: [0.95, 0.92, 0.88],
});
/**
 * Joint mortar of bare masonry, as a share of the stone it binds. Recessed joints
 * read darker than the faces they part already, from baked crevice occlusion:
 * much below this and the joints outdraw the stone, near black from any distance.
 */
const WEATHER_OF_SLOT = Object.freeze({ stone: 'stone', wood: 'timber', roof: 'roof' });
/**
 * A little of the medieval kit's daylight in each family — warm grey stone,
 * cream render, brown timber — at its own brightness, lifted by `gain`. `keep`
 * is how much of the town's own hue stays: high, so granite stays cool grey and
 * sandstone warm, rose render rose and ochre ochre. Pulled harder (keep 0.2-0.4)
 * every town came out the same warm limestone. Roofs take no pull at all:
 * slate against terracotta is the first thing that tells two towns apart.
 */
const KIT_HUE = Object.freeze({
  stone: Object.freeze({ hue: [1.24, 1.0, 0.74], keep: 0.78, gain: 1.04 }),
  // The rubble photograph is darker and greyer than dressed faces: lifted, and pulled a little more.
  rubble: Object.freeze({ hue: [1.24, 1.0, 0.74], keep: 0.55, gain: 1.28 }),
  render: Object.freeze({ hue: [1.14, 1.0, 0.78], keep: 0.72, gain: 1.14 }),
  // Pulled hard: the workshop's browns are red ones, and a log town came out all mahogany.
  wood: Object.freeze({ hue: [1.2, 0.98, 0.76], keep: 0.42, gain: 0.94 }),
});
const LUMA = [0.3, 0.55, 0.15];
/** Sky and ground light in a leaf's shade, beside a wall's 1. */
const LEAF_SHADE = Object.freeze({ fill: 1.8, bounce: 1.6 });
const FORGED_IRON = new THREE.Color('#464039');

function kitHued(albedo, { hue, keep, gain }) {
  const scale = 1 / (hue[0] * LUMA[0] + hue[1] * LUMA[1] + hue[2] * LUMA[2]);
  const target = vec3(...hue.map((channel) => channel * scale * gain));
  return mix(target.mul(dot(albedo, vec3(...LUMA))), albedo.mul(gain), keep);
}
/** Offset, in metres, between two instances' weathering, from their stable seed. */
const SEED_SPREAD = 173;

/**
 * Grade one workshop material. Weathering is placed in the mesh's own frame,
 * where the ground is y = 0, so it follows every instance; `seed` (a node)
 * shifts the pattern, so a street of one pooled variant is not weathered alike.
 *
 * @param {object} material a workshop material (ProceduralWorkshopMaterials)
 * @param {string} slot its material family
 * @param {{ plastered?: boolean, seed?: import('three/tsl').Node, gathered?: ?import('three/tsl').Node }} [options]
 *   whether the `mortar` family is a rendered wall, the weathering offset seed, and the building's
 *   own moss, grime and wear against the average (weatherTownLayers)
 */
export function gradeTownMaterial(material, slot, { plastered = true, seed = float(0), heightNode = positionGeometry.y, bakedAoNode = null, gathered = null, palette = null, hasRelief = false } = {}) {
  if (slot === 'metal') {
    // The workshop's fittings are brass; a town's hinges, studs, brackets and
    // shutter stays are warm forged iron, lifted by the shared sky/ground bounce.
    material.color.copy(FORGED_IRON);
    material.metalness = 0.5;
    material.roughness = 0.62;
  }
  const grade = FAMILY_GRADE[slot];
  if (!grade) {
    // Emissive and metal families are left as authored; the dithered instance
    // material still wants an explicit colour node to vary.
    material.colorNode ??= materialColor;
    if (slot === 'metal') {
      const shade = buildingShadeEmission(material.colorNode, { fill: 1.4, bounce: 1.6 });
      material.emissiveNode = material.emissiveNode ? material.emissiveNode.add(shade) : shade;
    }
    if (slot === 'foliage') {
      // Leaves let the sky through: without it an ivy or a grown crown is black wherever the sun is not.
      const leaf = material.vertexColors ? material.colorNode.rgb.mul(vertexColor().rgb) : material.colorNode.rgb;
      material.emissiveNode = buildingShadeEmission(leaf, LEAF_SHADE);
    }
    return;
  }
  const { jointDarkening, relief, roughness: familyRoughness, archAo: archAoConfig } = getSettlementVisualQualityConfig().materials;
  // A masonry finish dressed in the town's rubble set is a stone wall, graded as stone;
  // without one, its `mortar` family is the joint mortar behind the blocks.
  const rubble = slot === 'mortar' && !plastered && Boolean(material.map);
  const role = rubble ? 'stone' : slot;
  if (material.normalMap && relief[role]) material.normalScale.multiplyScalar(relief[role]);
  const joints = slot === 'mortar' && !plastered && !rubble;
  const familyKey = slot === 'mortar' && !rubble ? (plastered ? 'plaster' : 'mortar') : WEATHER_OF_SLOT[role];
  const family = WEATHER_FAMILIES[familyKey];
  const tone = joints ? grade.map((channel) => channel * jointDarkening) : grade;
  const spread = seed.mul(SEED_SPREAD);
  // Three multiplies vertex colours in after the colour node, which would put the
  // per-stone palette back after it was graded: take it in here instead.
  // Start from the colour node, not the bare colour: stone grain (workshop/StoneGrain.js) lives there.
  const base = (material.colorNode ?? materialColor).rgb;
  const painted = material.vertexColors ? base.mul(vertexColor().rgb) : base;
  material.vertexColors = false;
  let albedo = painted.mul(vec3(...(rubble ? FAMILY_GRADE.stone : tone)));
  const hued = rubble ? KIT_HUE.rubble : slot === 'mortar' ? (plastered ? KIT_HUE.render : null) : KIT_HUE[slot];
  if (hued) albedo = kitHued(albedo, hued);
  albedo = townPigment(albedo, familyKey, palette, joints, bakedAoNode);
  const place = positionGeometry.add(vec3(spread, 0, spread.mul(0.61)));
  const weathered = weatherTownLayers(albedo, {
    place,
    up: normalWorld.y,
    height: heightNode,
    family,
    gathered,
  });
  // Moss under the wet film: rain darkens and glosses it with the stone it grows on.
  const roughnessMul = familyRoughness[role] ?? 1;
  let baseRoughness = clamp((material.roughnessNode ?? materialRoughness).mul(roughnessMul), 0.22, 1);
  const originalNormal = material.normalNode ?? materialNormal;
  const detail = hasRelief ? surfaceRelief(role === 'roof', originalNormal) : null;
  const baseNormal = detail?.normal ?? originalNormal;
  if (detail) baseRoughness = baseRoughness.add(detail.roughness).min(1);
  let footColor = detail ? weathered.color.mul(detail.gain) : weathered.color;
  let footing = null;
  if (slot !== 'roof') {
    // The wall's foot in the soil of the terrain it stands on (WSC PR 7), under moss and rain.
    footing = groundTownFoundation({ color: footColor, roughness: baseRoughness }, {
      height: heightNode,
      noise: planarNoise(NOISE.patch, place.xz.mul(0.9)).sub(0.5),
    });
    footColor = footing.color;
    baseRoughness = footing.roughness;
  }
  const mossLayer = mossCoat(weathered.moss);
  const mossed = blendCoat({ color: footColor, roughness: baseRoughness, normal: baseNormal }, {
    color: mossLayer.color,
    roughness: mossLayer.roughness ?? baseRoughness,
    normal: mossLayer.normal(baseNormal),
  }, weathered.moss.mask);
  publishCoatCoverage(material, { moss: weathered.moss.mask });
  // Deterministic local architectural occlusion applied strictly to indirect/ambient
  // lighting (`aoNode` and `buildingShadeEmission`), never baking into physical albedo
  // or double-darkening. Strictly ordered smoothstep edges (`edge0 < edge1`).
  const { underEaveStrength, wallFootStrength, wallFootHeightMeters, cavityStrength } = archAoConfig;
  const underEave = float(1).sub(smoothstep(-0.75, -0.1, normalWorld.y)).mul(underEaveStrength);
  const wallFootAo = slot === 'roof'
    ? float(0)
    : float(1).sub(smoothstep(0, wallFootHeightMeters, heightNode)).mul(wallFootStrength);
  const cavity = bakedAoNode === null ? float(1) : mix(float(1), clamp(bakedAoNode, 0, 1), cavityStrength);
  const archAo = clamp(float(1).sub(underEave).mul(float(1).sub(wallFootAo)).mul(cavity), 0.35, 1);
  material.colorNode = mossed.color;
  const wet = wetTownSurface(material.colorNode, mossed.roughness, normalWorld.y, TOWN_WET_FAMILIES[familyKey]);
  material.colorNode = wet.color;
  material.roughnessNode = wet.roughness;
  const baseAo = material.aoNode ?? (material.aoMap ? materialAO : float(1));
  material.aoNode = baseAo.mul(archAo);
  const ownShade = buildingShadeEmission(material.colorNode).mul(archAo);
  const shadeEmission = footing ? footing.groundLight(ownShade, material.colorNode) : ownShade;
  material.emissiveNode = material.emissiveNode ? material.emissiveNode.add(shadeEmission) : shadeEmission;
  if (material.normalMap && !material.normalNode) {
    // Share the lit normal's sample and UV transform. A separate texture() here
    // made the shader fetch the same normal map twice for every visible wall.
    const normal = materialNormal.getTexture('normal').xyz.mul(2).sub(1);
    const scale = materialNormal.getCache('normalScale', 'vec2');
    material.roughnessNode = filterSpecularRoughness(wet.roughness, normal.mul(vec3(scale, 1)));
  }
  if (mossed.normal !== originalNormal) material.normalNode = mossed.normal;
}
