import * as THREE from 'three/webgpu';
import { attribute, color, float, mix, normalMap, normalWorld, normalWorldGeometry, positionGeometry, positionWorld, smoothstep, step, uniform, uv, vec2, vec3 } from 'three/tsl';
import { layOverGround } from './layOverGround.js';
import { lampGlint } from '../../../stylized/air/lampGlint.js';
import { NOISE, planarNoise } from '../../../locations/materials/locationNoise.js';
import { untiledPavingSamples } from './pavingUntiling.js';
import { treadPaving } from '../../../../render/materials/townWeathering.js';
import { TOWN_WET_FAMILIES, wetTownSurface } from '../../../../render/materials/townWetness.js';
import { pavingBounceGain, pavingFillGain, buildingShadeEmission } from '../../../stylized/forest/foliageLight.js';
import { sampleWetnessField, wetnessFieldEnabled } from '../../../weather/wetness/wetnessField.js';
import { TOWN_GROUND, townEarthNode } from '../../../../render/materials/townGroundContact.js';
import { blendCoat } from '../../../../render/materials/surfaceLayers/PbrCoatBlend.js';
import { snowCoat } from '../../../stylized/surfaceCoatings/SnowCoat.js';
import { townSnowAmount, townSnowColour } from '../view/SettlementSnow.js';
import { getSettlementVisualQualityConfig } from '../../../../config/SettlementVisualQualityConfig.js';

/** Paving wears a hint of the town's own stone over the photographed surface. */
const STONE_TINT = Object.freeze({
  granite: '#f4f0e8',
  limestone: '#fff4dc',
  // Warm enough to belong to its town, short of turning grey flags orange.
  sandstone: '#f8e8d4',
});
/** The earth photograph is darker than the tone it is tinted to; this brings the product back to it. */
const EARTH_LIFT = 1.75;
/**
 * How much of the ground trodden earth covers at its heart, and between which edge values it thins
 * out to nothing. It is blended over the terrain rather than tinted to it: the CPU's idea of the
 * ground's colour is up to a quarter off what is drawn, which outlined every house.
 */
const EARTH_COVER = 0.76;
/** How much paler than the soil its small stones are. */
const EARTH_STONES = 0.25;
const EARTH_RIM = Object.freeze([0.1, 0.8]);
/** How far, in edge value, noise pushes that rim in and out. */
const EARTH_RIM_SPREAD = 0.4;
/** How far, in the height the border is cut by, soil lies up the last stones of a pavement, and how much of them it hides. */
const SOIL_REACH = 0.42;
/** The laid earth beside it is the same soil through a photograph of dirt; without that share the rim shone twice as bright. */
const SOIL_TONE = 0.46;
const SOIL_COVER = 0.85;
/** How much of the stones a drift of soil hides out in the open. */
const DRIFT_COVER = 0.6;
/**
 * How far each layer is drawn before the ground (layOverGround), on top of its geometric lift: distant paving shares
 * depth precision with the terrain a few centimetres beneath it.
 */
const OVER_GROUND = Object.freeze({ earth: 2, cobble: 3, flagstone: 4, shade: 5 });

/**
 * When each layer is drawn, as a render order: earth over the finished terrain, then the stones over the earth. A slab of
 * earth floats centimetres over a dip, higher than the stones there; drawn after them it lay over the street in patches
 * with the straight edges of its triangles. It writes no depth, so stones drawn later always cover it.
 */
export const PAVING_ORDER = Object.freeze({ earth: 1, cobble: 2, flagstone: 2 });

/**
 * The occlusion layer's material: black, laid over the ground by how much sky a
 * vertex has lost (SettlementPavingGeometry.addShade). One for every town.
 */
export function createShadeMaterial() {
  const material = new THREE.MeshBasicNodeMaterial({
    color: '#0d0b09',
    transparent: true,
    depthWrite: false,
  });
  material.opacityNode = attribute('pavingEdge', 'float').oneMinus().pow(2.2).mul(getSettlementVisualQualityConfig().lighting.groundShadeOpacity);
  material.name = 'settlement-ground-shade';
  return layOverGround(material, OVER_GROUND.shade);
}

/**
 * The material of one paving layer in one surface set.
 *
 * @param {'earth'|'cobble'|'flagstone'} layer
 * @param {{ color: THREE.Texture, normal: THREE.Texture, arm: THREE.Texture }} set
 * @param {string} stoneStyle the settlement's stone, for the tint
 * @param {number} [townSnow] the snow its biome always holds, 0..1 (SettlementClimate)
 */
export function createPavingMaterial(layer, set, stoneStyle, townSnow = 0) {
  const material = new THREE.MeshStandardNodeMaterial({
    // Earth's tone outside the WSC window: the town's ground, as the walls' feet are there.
    color: layer === 'earth'
      ? new THREE.Color().setRGB(TOWN_GROUND[0] * EARTH_LIFT, TOWN_GROUND[1] * EARTH_LIFT, TOWN_GROUND[2] * EARTH_LIFT)
      : (STONE_TINT[stoneStyle] ?? '#ffffff'),
    map: set.color,
    normalMap: set.normal,
    // Crisp cobble/flagstone relief for raking sunlight; earth stays softer.
    normalScale: new THREE.Vector2(
      layer === 'earth' ? 1.0 : getSettlementVisualQualityConfig().materials.pavingNormalScale,
      layer === 'earth' ? 1.0 : getSettlementVisualQualityConfig().materials.pavingNormalScale,
    ),
    // Packed AO / roughness / metalness: three reads AO from red, roughness from green.
    roughnessMap: set.arm,
    aoMap: set.arm,
    aoMapIntensity: 1,
    roughness: 1,
    metalness: 0,
    vertexColors: true,
    envMapIntensity: 0.6,
  });
  // The border breaks up stone by stone: toward the edge only texels standing
  // proud survive — the occlusion map is dark in the joints, so those go first.
  // The cut also follows two noises fixed in the world: lobes a metre across, where
  // feet spread it, and grit within them. Both are mipmapped, so the edge neither
  // sparkles as a per-pixel hash did nor draws a line.
  const cut = smoothstep(0.05, 1, attribute('pavingEdge', 'float'));
  // The mesh's own frame is the town's plan, upright and fixed in the world; render space moves with the player's origin.
  const place = positionGeometry;
  const spread = (kind, scale) => planarNoise(kind, place.xz.mul(scale)).mul(0.9).add(0.5).clamp(0, 1);
  const lobes = spread(NOISE.patch, 0.9);
  const grain = lobes.mul(0.55).add(spread(NOISE.grit, 2.3).mul(0.45));
  // Colour, relief and occlusion all from one untiled pair of frames, or the relief alone still tiles.
  const surface = untiledPavingSamples(set, uv());
  const proud = surface.arm.r.mul(0.38).add(grain.mul(0.58)).add(0.04);
  const lying = streetSnow(proud, spread, uniform(townSnow));
  if (layer === 'earth') {
    const rim = attribute('pavingEdge', 'float').add(grain.sub(0.5).mul(EARTH_RIM_SPREAD));
    material.opacityNode = smoothstep(...EARTH_RIM, rim).oneMinus().mul(EARTH_COVER);
    // Blended as a transparent material is, but drawn among the opaque ones, before the stones (PAVING_ORDER).
    material.blending = THREE.CustomBlending;
    material.blendSrcAlpha = THREE.OneFactor;
    material.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    material.depthWrite = false;
  } else {
    material.opacityNode = step(cut, snowedBorder(proud, lying, lobes, attribute('pavingEdge', 'float')));
    material.alphaTest = 0.5;
  }
  material.normalNode = normalMap(surface.normal.rgb, vec2(material.normalScale));
  material.aoNode = mix(surface.arm.r, 1, lying);
  // Paving lies flat open to the rain: stone's darkening and wet gloss, so a
  // street in the rain reads wet rather than only foggy.
  // With the wetness field on, the street is as wet as the ground it is laid on.
  const family = wetnessFieldEnabled()
    ? { ...TOWN_WET_FAMILIES.stone, wetness: sampleWetnessField(positionWorld.xz).film }
    : TOWN_WET_FAMILIES.stone;
  // Earth is the soil of the terrain it is laid on (WSC PR 7), TOWN_GROUND beyond the WSC window.
  const tint = layer === 'earth' ? townEarthNode('pavingEarth').mul(EARTH_LIFT) : color(material.color);
  let laidColour = pavingColour(surface, tint);
  if (layer === 'earth') {
    // Small stones and clods a finger to a hand across, which the photograph's 3 m do not hold.
    const stones = smoothstep(0.24, 0.36, planarNoise(NOISE.grit, place.xz.mul(12)));
    const clods = spread(NOISE.fbm, 2.6).mul(0.7).add(0.65);
    laidColour = laidColour.mul(clods).mul(stones.mul(EARTH_STONES).add(1));
  }
  if (layer !== 'earth') {
    // The last stones sink into the soil, joints first: cut clean, a pavement ended like a sheet of paper.
    const sunk = smoothstep(proud.sub(SOIL_REACH), proud, cut).mul(smoothstep(0, 0.25, cut)).mul(SOIL_COVER);
    // And soil drifts over the middle in patches metres across, lying in the hollows: a square is not one clean sheet.
    const patch = smoothstep(0.12, 0.4, planarNoise(NOISE.patch, place.xz.mul(0.21).add(5.3)));
    const drifted = patch.mul(smoothstep(0.35, 0.75, proud).oneMinus()).mul(DRIFT_COVER);
    laidColour = mix(laidColour, townEarthNode('pavingSoil').mul(grain.mul(0.5).add(0.75)).mul(SOIL_TONE), sunk.max(drifted));
  }
  const wet = wetTownSurface(laidColour, surface.arm.g, float(1), family);
  const coat = snowCoat(place, normalWorldGeometry, lying);
  const snowed = blendCoat(
    { color: wet.color, roughness: wet.roughness, normal: material.normalNode },
    { color: townSnowColour(float(1)).mul(coat?.tint ?? vec3(1)), roughness: float(0.7).add(coat?.roughness ?? 0), normal: coat?.normal() },
    lying,
  );
  material.colorNode = snowed.color;
  material.roughnessNode = snowed.roughness;
  material.normalNode = snowed.normal;
  const shade = buildingShadeEmission(material.colorNode, { fill: pavingFillGain(), bounce: pavingBounceGain() });
  // Stones proud of their joints, polished by feet, take the evening's damp; soil does not shine.
  material.emissiveNode = layer === 'earth' ? shade
    : shade.add(lampGlint(normalWorld, smoothstep(0.35, 0.85, surface.arm.r).mul(spread(NOISE.patch, 0.35).mul(0.8).add(0.2)).mul(lying.oneMinus())));
  layOverGround(material, OVER_GROUND[layer]);
  material.name = `settlement-paving-${layer}-${set.name}`;
  return material;
}

/**
 * How proud a pavement's border stands under snow, against its `cut`. Snow fills the gaps between the last stones, or the
 * rim is a dark line in the white, and in the last strip it thins out along `lobes` a metre across: filled to the end, the
 * ribbon's own straight side cut across the snowfield. Stones take no part, or single ones stand out as grey flecks.
 */
export function snowedBorder(proud, lying, lobes, edge) {
  return mix(proud, mix(float(1.5), lobes.mul(0.95), smoothstep(0.7, 1, edge)), lying);
}

/**
 * Where snow lies on a street: whole along its borders, trodden thin down the middle, where the stones that stand proud
 * come through in patches. `townSnow` is what the town's biome always holds.
 */
function streetSnow(proud, spread, townSnow) {
  const trodden = smoothstep(0.25, 0.85, attribute('pavingEdge', 'float')).oneMinus();
  const worn = trodden.mul(spread(NOISE.patch, 0.4).mul(0.55).add(proud.mul(0.35)));
  return smoothstep(0.12, 0.5, townSnowAmount(townSnow).sub(worn));
}

/**
 * How dark a joint gets in the colour itself. Three applies the occlusion map
 * to ambient light only, so under sun a joint between setts was as bright as
 * the stones and a square read as one flat sheet.
 */
function jointShadeAmount() {
  return getSettlementVisualQualityConfig().materials.pavingJointShade;
}
/**
 * The untiled set, toned. A broad drift moves the tone, and trodden grime gathers
 * in patches over that. Joints darken from the occlusion, so the stones read in
 * sun as well as shade.
 */
function pavingColour(surface, tint) {
  const laid = uv();
  const drift = planarNoise(NOISE.broad, laid.mul(0.11).add(3.7)).mul(0.16).add(1);
  const joints = mix(float(jointShadeAmount()), float(1), smoothstep(0.25, 0.85, surface.arm.r));
  return treadPaving(surface.color.rgb.mul(tint).mul(drift).mul(joints), laid);
}
