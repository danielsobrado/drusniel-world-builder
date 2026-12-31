import { closeControl } from './closeFoliageSettings.js';
import { crownSkyGain, crownSkyWeight } from './crownLighting.js';
import { normalizeFoliageVisualOverride } from './FoliageVisualParameters.js';
import { foliageVisualUniforms as visual, syncFoliageVisualUniforms, foliageVisualUniformValues } from './FoliageVisualUniforms.js';
import { BASELINE_FOLIAGE_CALIBRATION, splitFoliageCalibration } from './foliageCalibrationParameters.js';
import { foliageCalibration, foliageCalibrationState, setFoliageCalibrationOverride } from './foliageCalibration.js';
import * as THREE from 'three/webgpu';
import { getSettlementVisualQualityConfig } from '../../../config/SettlementVisualQualityConfig.js';
import {
  cameraViewMatrix,
  clamp,
  faceDirection,
  float,
  fract,
  max,
  mix,
  normalMap,
  normalView,
  normalViewGeometry,
  normalWorld,
  positionGeometry,
  positionView,
  positionViewDirection,
  positionWorld,
  smoothstep,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { frameUniform as uniform } from '../../../render/FrameUniforms.js';
import { authoredTexture } from '../AuthoredTextureNode.js';
import { authoredGreenMask } from './foliagePalette.js';
import { MAX_FOLIAGE_CUTOUT_EDGE_AIR, validateFoliageCutoutEdgeAir } from './foliageCutoutEdgeConfig.js';
import { worldNoiseField } from '../worldNoise.js';
import { WORLD_NOISE_LAYERS, WORLD_NOISE_METERS } from '../worldNoiseLayout.js';
import { MEADOW_PATCH_METERS } from '../meadow/meadowColorNodes.js';
import { sampleWorldSurfaceContextAt } from '../worldSurfaceContext/WorldSurfaceContextState.js';
import { townSurfaceAmbient } from '../worldSurfaceContext/TownSurfaceAmbient.js';
import { worldSurfaceAmbient } from '../worldSurfaceContext/WorldSurfaceAmbient.js';
import { canopySkyTint } from './canopySkyFill.js';

/** Share of foliage vs woody-stem normals bent to the sky when puff normals are absent. */
const SKYWARD_FOLIAGE_NORMAL = 0.28;
const SKYWARD_WOODY_NORMAL = 0.10;
/** Strength of a plant's own normal map over the bent/puff normal. */
const UNDERSTORY_NORMAL_STRENGTH = 0.35;
/** Crown in-scatter: metres over which it ramps, and its share of the sky fill. */
const CROWN_AIR_START = 38;
const CROWN_AIR_END = 260;
const CROWN_AIR = 0.26;
/** Thicker air pulls the ramp in by the root of its fog scale, up to this factor. */
const MAX_AIR_REACH = 2.5;
/**
 * Share of the sky fill a trunk's shaded faces take. Crowns and understory share one
 * leaf fill (calibration `leafSkyFill`), so trees and bushes stand in one light: at 0.48
 * shaded crowns got ~75% of a bush's light and read black at sunset (2026-12-01
 * sweep C2, docs/guides/vegetation/foliage-lighting-2026-12-01.md §5.1).
 */
const BARK_FILL = 1.05;
/** Share of the ground's bounce light a downward/lower face takes; crowns match the understory's (C2). */
const CROWN_BOUNCE = 1.65;
const BARK_BOUNCE = 1.3;
/**
 * Stone takes several times bark's share: under this scene's thin ambient a backlit
 * boulder (atlas albedo ~0.25) otherwise renders as a black lump on bright ground.
 */
const ROCK_FILL = 3.5;
const ROCK_BOUNCE = 4;
// Understory now gets GPU puff normals + wrapped diffuse + rim glow, so keep
// ambient sky fill restrained to stay right in the meadow's saturation & value.
const UNDERSTORY_BOUNCE = 1.65;
const BLOSSOM_FILL = 1.15;
const BLOSSOM_BOUNCE = 1.4;
/** Settlement paving's fill and bounce (`SettlementPavingMaterial`): read dynamically from the active YAML profile. */
export function pavingFillGain() { return getSettlementVisualQualityConfig().lighting.pavingFill; }
export function pavingBounceGain() { return getSettlementVisualQualityConfig().lighting.pavingBounce; }
export const PAVING_FILL = getSettlementVisualQualityConfig().lighting.pavingFill;
export const PAVING_BOUNCE = getSettlementVisualQualityConfig().lighting.pavingBounce;
/**
 * Shared canopy-floor sky fill consumed identically by shaded forest terrain
 * (`terrainMaterial.js`), near grass blades (`meadowBladeMaterial.js`), and
 * far grass cards (`meadowCardMaterial.js`) so woodland blades and floor stay
 * in the exact same indirect light instead of inverting dark under canopy.
 */
export const FOREST_FLOOR_FILL = 0.62;
/**
 * The least of that fill open ground takes, as a share of a full canopy's: 0 in the country, and in a
 * town `lighting.groundShade` (SettlementGroundBounce), whose houses' shadows otherwise lie navy on the soil.
 */
export const townGroundShade = uniform(0);
/** Terrain uses the existing sky fill and the hemisphere ground colour. */
export function forestSkyFill(material, albedo, floor, family, settings) {
  const fill = groundFillLight(albedo, floor.r, { family });
  if (!settings?.enabled || !settings.lighting) return fill;
  const shade = floor.a.oneMinus();
  const transmission = shade.mul(settings.occlusion).oneMinus();
  material.aoNode = material.aoNode ? material.aoNode.mul(transmission) : transmission;
  const bounce = albedo.mul(foliageLight.groundColor).mul(foliageLight.fill).mul(shade).mul(settings.bounce);
  return fill.mul(transmission).add(bounce);
}

export function groundFillLight(albedo, canopy, { family = 'ground', tint = canopySkyTint(foliageLight, { canopy, family }) } = {}) {
  // V01: the floor's fill takes the canopy colour it lies under (null, unchanged, while off).
  return foliageSkyFill(albedo, FOREST_FLOOR_FILL, tint).mul(float(canopy).max(townGroundShade));
}

/** Metres up a trunk over which the bounce off the ground fades. */
const BOUNCE_REACH = 5;

/**
 * A restrained sky fill shared by crowns and understory, updated once a frame.
 * Direct transmission uses the scene light's colour, intensity and shadows.
 */
export const foliageLight = Object.freeze({
  /** Transmission gain, applied to already-shadowed direct radiance. */
  strength: uniform(0.28),
  /** Sky fill lifting the canopy's shaded interior. */
  fill: uniform(0.3),
  skyColor: uniform(new THREE.Color('#ffffff')),
  /**
   * Distance in-scatter: the scene fog's hue at the sky fill's level, so far crowns
   * lean to the horizon they stand against and not to the zenith (look bible, rule 4).
   */
  airColor: uniform(new THREE.Color('#ffffff')),
  /** The hemisphere's ground colour: light coming back up off the forest floor. */
  groundColor: uniform(new THREE.Color('#000000')),
  sunDirection: uniform(new THREE.Vector3(0, 1, 0)),
  /** Distance multiplier on the in-scatter ramp: humid regions haze their near trees. */
  airReach: uniform(1),
});

/**
 * The configured leaf sky fill as a share of its baseline, for layers that carry their
 * own fill term (the meadow's blades and cards, bark): one knob lifts grass, shrubs,
 * crowns and trunks together (look bible rule 8). At 1.32 crowns and shrubs took 1.5x
 * and grass and bark none. Kept out of foliageCalibration.js, whose source is part of
 * the impostor bake signature: this changes no baked pixel.
 */
export const leafSkyFillShare = foliageCalibration.leafSkyFill.div(BASELINE_FOLIAGE_CALIBRATION.leafSkyFill);
/**
 * The shared leaf transmission for the meadow's own backlight term, as the square root of
 * its share: blades are thin and backlit edge-on, and the full 2x washed morning and noon
 * grass to straw (saturation 0.56 -> 0.51) while golden hour gained.
 */
export const leafTransmissionShare = foliageCalibration.leafTransmission.div(BASELINE_FOLIAGE_CALIBRATION.leafTransmission).sqrt();

let visualOverride = null;
let configuredCutoutEdgeAir = 0;
let cutoutEdgeEnabled = false;
const cutoutEdgeAir = uniform(0);

export function configureFoliageCutoutEdgeAir(value = 0, lab = false) {
  configuredCutoutEdgeAir = validateFoliageCutoutEdgeAir(value);
  cutoutEdgeEnabled = lab || value > 0;
  cutoutEdgeAir.value = configuredCutoutEdgeAir;
}

export function foliageCutoutEdgeEnabled() {
  return cutoutEdgeEnabled || !!closeControl('edge');
}

/** Approximate the pixel footprint on the kept side of a stable alpha cutout. */
export function cutoutFringe(alpha, cut, opacity = alpha, strength = cutoutEdgeAir) {
  // Keep the original trial at 0.18. Higher settings soften farther into the
  // alpha fringe so the effect survives downscaled views.
  const spread = strength.sub(0.18).div(MAX_FOLIAGE_CUTOUT_EDGE_AIR - 0.18).clamp(0, 1);
  const width = alpha.fwidth().mul(spread.mul(1.5).add(1)).add(spread.mul(0.09))
    .clamp(1e-4, spread.mul(0.15).add(0.25));
  return smoothstep(0, width, opacity.sub(cut)).oneMinus().mul(strength);
}

/** Exchange only the difference from the fringe already mixed into this surface. */
export function foliageEdgeShare(material, alpha, cut, opacity, mask, original = material.foliageOriginalRimNode) {
  const edge = closeControl('edge')?.edgeValues;
  if (!edge) return cutoutFringe(alpha, cut, opacity).mul(mask);
  const day = smoothstep(-0.2, 0.2, foliageLight.sunDirection.y);
  const weight = cutoutFringe(alpha, cut, opacity, float(edge.air)).min(edge.cap).mul(day)
    .mul(mask).mul(material.foliageBaseRampNode ?? float(1));
  if (!original) return weight;
  return weight.sub(original).max(0).div(original.oneMinus().max(1e-4)).clamp(0, 1);
}

/** Shared cutout treatment for the authored mesh paths' foliage texels. */
export function applyUnderstoryCutoutFringe(material, role = 'auto') {
  if (!foliageCutoutEdgeEnabled() || !material.map || !material.opacityNode || !['auto', 'leaf', 'foliage'].includes(role)) return;
  const sample = authoredTexture(material.map);
  const leaves = role === 'auto' ? authoredGreenMask(sample.rgb) : float(1);
  const fringe = foliageEdgeShare(material, sample.a, material.alphaTest, material.opacityNode,
    leaves.mul(material.foliageVisibilityNode ?? float(1)));
  material.colorNode = material.colorNode.mul(fringe.oneMinus());
  const air = foliageFringeLight(fringe);
  material.emissiveNode = material.emissiveNode?.add(air) ?? air;
}

/**
 * QA multipliers of existing uniforms, plus foliage calibration keys as absolute
 * values (foliageCalibrationParameters.js). Both are validated before anything
 * changes. Null restores normal synchronization.
 */
export function setFoliageVisualOverride(values = null) {
  const { calibration, rest } = values === null ? { calibration: null, rest: null } : splitFoliageCalibration(values);
  const { cutoutEdgeAir: edge, ...overrides } = rest ?? {};
  const weight = edge === undefined ? configuredCutoutEdgeAir : validateFoliageCutoutEdgeAir(edge);
  visualOverride = normalizeFoliageVisualOverride(rest === null ? null : overrides);
  syncFoliageVisualUniforms(visualOverride);
  setFoliageCalibrationOverride(calibration);
  cutoutEdgeAir.value = weight;
}

export function foliageVisualState() {
  const calibration = foliageCalibrationState();
  return {
    override: visualOverride ? { ...visualOverride } : null,
    transmission: foliageLight.strength.value,
    sharedFill: foliageLight.fill.value,
    airReach: foliageLight.airReach.value,
    cutoutEdgeAir: cutoutEdgeAir.value,
    ...foliageVisualUniformValues(),
    calibration: calibration.active,
    calibrationConfigured: calibration.configured,
    calibrationOverride: calibration.override,
  };
}

/**
 * Copies the hemisphere's linear colour and capped intensity into the fill.
 *
 * @param {{ directional?: THREE.DirectionalLight, hemisphere?: THREE.HemisphereLight } | null} sky
 * @param {?THREE.Color} fogColor the sky's own fog colour; without it the air keeps the sky colour
 */
export function syncFoliageLight(sky, fogColor = null) {
  const hemisphere = sky?.hemisphere;
  if (hemisphere) foliageLight.skyColor.value.copy(hemisphere.color);
  else foliageLight.skyColor.value.setRGB(0, 0, 0);
  const air = foliageLight.airColor.value.copy(foliageLight.skyColor.value);
  const fogLuminance = fogColor ? luminance(fogColor) : 0;
  // The fog's hue, the sky fill's energy: fog colour alone is over twice as bright.
  if (fogLuminance > 1e-4) air.copy(fogColor).multiplyScalar(luminance(foliageLight.skyColor.value) / fogLuminance);
  if (hemisphere) foliageLight.groundColor.value.copy(hemisphere.groundColor);
  else foliageLight.groundColor.value.setRGB(0, 0, 0);
  foliageLight.airReach.value = airReach(sky?.fogDensityScale) * (visualOverride?.airReach ?? 1);
  foliageLight.fill.value = Math.min(Math.max(hemisphere?.intensity ?? 0, 0) * 0.35, 0.7) * (visualOverride?.sharedFill ?? 1);
  // Light intensity and colour are already included in the lighting model.
  foliageLight.strength.value = sky?.directional ? foliageCalibration.leafTransmission.value * (visualOverride?.transmission ?? 1) : 0;
  if (sky?.directional) foliageLight.sunDirection.value.copy(sky.directional.position)
    .sub(sky.directional.target.position).normalize();
}

export function airReach(fogDensityScale) {
  return Math.min(MAX_AIR_REACH, Math.max(1, Math.sqrt(Number.isFinite(fogDensityScale) ? fogDensityScale : 1)));
}

function luminance(colour) {
  return colour.r * 0.2126 + colour.g * 0.7152 + colour.b * 0.0722;
}

/** `tint` is V01's per-channel canopy factor on the sky colour (`canopySkyTint`), or null. */
/** V01 tint for a layer with its own sky term (meadow blades and cards); null while off. */
export function groundCanopySkyTint(canopy, family) {
  return canopySkyTint(foliageLight, { canopy, family });
}

export function foliageSkyFill(color, amount, tint = null) {
  const sky = tint ? foliageLight.skyColor.mul(tint) : foliageLight.skyColor;
  return color.mul(sky).mul(foliageLight.fill).mul(amount);
}

/**
 * Lights green leaf groups smoothly like the meadow while keeping lower skyward
 * blend on woody stems and bark so internal shrub branches hold 3D shading contrast.
 * Call after applyPlantMotion, which may replace `normalNode`.
 */
export function applySkywardNormal(material, atlasSample = null) {
  const authored = material.normalNode ?? (material.foliageShapeNormalNode ? normalViewGeometry : normalViewGeometry.mul(faceDirection));
  // Materials with 3D GPU puff normals already carry smooth volumetric shading;
  // double-bending them straight up aims every sunlit shrub into the noon sun.
  if (material.foliageShapeNormalNode) {
    material.normalNode = withAuthoredNormalMap(material, groundedNormal(material, authored));
    return material;
  }
  const up = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz;
  const sample = atlasSample ?? (material.map
    ? authoredTexture(material.map).rgb
    : material.colorNode ?? null);
  const skywardBlend = sample
    ? mix(
      float(SKYWARD_WOODY_NORMAL),
      float(SKYWARD_FOLIAGE_NORMAL),
      clamp(sample.g.sub(max(sample.r, sample.b)).mul(8.0), 0.0, 1.0),
    )
    : float(SKYWARD_FOLIAGE_NORMAL);
  material.normalNode = withAuthoredNormalMap(material, groundedNormal(material, mix(authored, up, skywardBlend.mul(visual.understorySkyward).clamp(0, 1)).normalize()));
  return material;
}

/**
 * A plant's foot shades as the ground it stands in: its view normal leans to the
 * terrain's. Stem cards stand vertical, so a high sun only grazed them and every
 * shrub stood on a black bar in sunlit grass (2026-11-24 captures).
 */
function groundedNormal(material, normal) {
  const ground = material.foliageGroundNormalNode;
  if (!ground) return normal;
  const groundView = cameraViewMatrix.mul(vec4(ground, 0)).xyz.normalize();
  return mix(normal, groundView, material.foliageGroundNormalWeightNode).normalize();
}

/**
 * A view normal with the material's own normal map laid back over it. Setting
 * `normalNode` stops a node material sampling its `normalMap`, so the bent normal
 * is perturbed here by the map's offset from the flat surface normal.
 */
export function withAuthoredNormalMap(material, geometricNormal) {
  if (!material.normalMap) return geometricNormal;
  const mapped = normalMap(authoredTexture(material.normalMap), vec2(visual.understoryNormalMap.mul(UNDERSTORY_NORMAL_STRENGTH)));
  const offset = mapped.sub(normalView);
  const optics = closeControl('optics')?.opticsValues;
  if (optics && material.foliageShapeNormalNode) {
    material.foliageMapOffsetNode = offset.mul(float(optics.mapLimit).div(offset.length().max(1e-5)).min(1));
    return geometricNormal;
  }
  return geometricNormal.add(offset).normalize();
}

/**
 * Blends the global hemisphere ground bounce with the local resolved WSC terrain
 * reflectance so crown undersides pick up cobblestones, leaf litter, straw or snow.
 */
export function crownLocalGroundBounce(wscAlbedo, wscValidity, share = 0.7) {
  const local = wscAlbedo.mul(1.25).clamp(0.03, 0.85);
  return mix(foliageLight.groundColor, local, wscValidity.clamp(0, 1).mul(share));
}

/**
 * Surface-albedo indirect fill for a tree crown (sky fill + ground bounce).
 * Kept separate from distance/rim atmosphere so per-instance leaf tints
 * (biome hue, autumn colour) tint reflected foliage light without colouring the air.
 */
export function treeFoliageSurfaceEmission(crown, visibility = float(1), localGround = null) {
  const ground = localGround ?? foliageLight.groundColor;
  // Ground bounce lifts lower and underside puffs toward the local floor beneath the tree.
  const skyFacing = normalWorld.y.mul(0.5).add(0.5).clamp(0, 1);
  const underside = skyFacing.oneMinus().pow(1.6);
  // Restrained sky-fill floor preserves deep mossy interior shadows without washing into artificial cyan.
  const skyVis = mix(visual.crownSkyFloor.mul(0.28).clamp(0, 1), float(1), visibility);
  const coreTint = mix(vec3(1), vec3(0.86, 0.96, 1.02), visual.crownCoreTint);
  const coreTemp = mix(coreTint, vec3(1), visibility);
  const skyTerm = foliageSkyFill(crown.mul(coreTemp), visual.crownFill.mul(foliageCalibration.leafSkyFill)).mul(skyVis)
    .mul(crownSkyGain());
  return skyTerm
    .add(crown.mul(ground).mul(foliageLight.fill).mul(underside).mul(visual.crownBounce.mul(CROWN_BOUNCE)).mul(mix(visual.crownBounceFloor.mul(0.35).clamp(0, 1), float(1), visibility)));
}

/**
 * Shared world-space painterly harmony for near 3D crowns, proxies, and impostors.
 * Combines per-tree temperature individuality, meadow macro-patch harmony, and
 * terrain/roof-scale world-space meso brushstrokes (cool blue-green to warm yellow-green).
 */
export function canopyPainterlyHarmony({
  canonicalXZ,
  worldPos,
  seed,
  label = 'crown',
}) {
  const treeTemp = mix(vec3(0.96, 1.005, 1.02), vec3(1.04, 1.00, 0.95), fract(seed.mul(7.31)));
  const macroPatch = varying(
    worldNoiseField(WORLD_NOISE_LAYERS.macro)(canonicalXZ.div(MEADOW_PATCH_METERS)).r,
    `${label}MacroPatch`,
  );
  const landscapeHarmony = mix(vec3(0.97, 1.005, 1.015), vec3(1.03, 1.005, 0.955), macroPatch);
  const worldCoord = varying(vec3(canonicalXZ.x, worldPos.y, canonicalXZ.y), `${label}WorldStroke`);
  const strokeUv = worldCoord.xz.add(vec2(worldCoord.y.mul(0.37), worldCoord.y.mul(-0.29)));
  const mesoA = worldNoiseField(WORLD_NOISE_LAYERS.meso)(strokeUv.div(WORLD_NOISE_METERS.meso));
  const mesoB = worldNoiseField(WORLD_NOISE_LAYERS.meso)(strokeUv.div(11.5).add(0.41));
  const stroke = mesoA.r.mul(0.55).add(mesoB.g.mul(0.45));
  const strokeTemp = mix(vec3(0.965, 0.995, 1.025), vec3(1.035, 1.015, 0.96), stroke);
  const strokeWeight = smoothstep(18, 50, positionView.length()).oneMinus();
  return treeTemp.mul(landscapeHarmony).mul(mix(vec3(1), strokeTemp, strokeWeight));
}

/**
 * Untinted atmospheric in-scatter and sky-edge dissolve for a tree crown.
 * Never multiplied by per-instance leaf/autumn tint, so crowns fade cleanly
 * into the actual horizon fog and sky colour behind them.
 */
export function treeFoliageAtmosphereEmission(skyEdge = null) {
  const air = treeAir();
  const airShadeWeight = mix(float(1.1), float(0.85), normalWorld.y.mul(0.5).add(0.5).clamp(0, 1));
  return foliageLight.airColor.mul(foliageLight.fill).mul(air).mul(airShadeWeight)
    .add(skyEdge ? foliageFringeLight(skyEdge, normalWorld.y.clamp(0, 1)) : vec3(0));
}

/** Live air colour for a cutout fringe, in the same light as the rest of the view. */
export function foliageFringeLight(weight, skyShare = float(0)) {
  return mix(foliageLight.airColor, foliageLight.skyColor, skyShare)
    .mul(foliageLight.fill).mul(weight);
}

/** The second view-matrix column is world up in view space, independent of camera tilt. */
export function crownSkyLight(visibility, snow, mask = float(1)) {
  const elevation = positionViewDirection.dot(cameraViewMatrix.element(1).xyz).negate();
  return foliageFringeLight(crownSkyWeight(visibility, snow, mask, elevation), smoothstep(0, 0.7, elevation));
}

/**
 * The same untinted air in-scatter the crowns, bark, rocks and shrubs take, for the ground
 * they stand on (terrain, meadow blades and cards). Without it a prop 40-260 m out took
 * the air and the floor under it did not, so far props read lighter than their ground
 * (look bible rule 4: one haze per view). `share` is `stylizedSurface.sky.groundAir`.
 */
export function groundAirEmission(share = 1) {
  return foliageLight.airColor.mul(foliageLight.fill).mul(treeAir()).mul(share);
}

function treeAir() {
  return smoothstep(CROWN_AIR_START, CROWN_AIR_END, positionView.length().mul(foliageLight.airReach)).mul(CROWN_AIR);
}

/**
 * The same air and fill on bark, and the floor's own light on its lower faces: lit
 * only by the sun and a thin ambient, a shaded trunk is a black bar in a green wood.
 */
/**
 * The sky share and ground bounce a receiver at this point gets (WSC PR 9): the
 * canopy and contact over it dim the sky fill, the ground beside it colours the
 * bounce. Outside the WSC window it is the plain hemisphere (`worldSurfaceAmbient`).
 */
function receiverAmbient(enabled, label) {
  if (!enabled) return { skyVisibility: float(1), groundBounce: foliageLight.groundColor, skyTint: null };
  // Per vertex, packed into one varying: these materials already carry several, and
  // the WSC sample's own three would push them toward the inter-stage limit.
  const sample = sampleWorldSurfaceContextAt(positionWorld.xz);
  const ambient = worldSurfaceAmbient(sample, foliageLight.groundColor);
  const packed = varying(vec4(ambient.groundBounce, ambient.skyVisibility), label);
  // V01 adds one vertex varying, only when enabled.
  const skyTint = canopySkyTint(foliageLight, { canopy: sample.canopy, family: label, varyingLabel: `${label}CanopySky` });
  return { skyVisibility: packed.w, groundBounce: packed.xyz, skyTint };
}

export function treeBarkEmission(bark, { height = positionGeometry.y, up = normalWorld.y, ambient = true } = {}) {
  const low = smoothstep(0, BOUNCE_REACH, height).oneMinus();
  const facing = up.negate().mul(0.5).add(0.5);
  const { skyVisibility, groundBounce, skyTint } = receiverAmbient(ambient, 'barkAmbient');
  return foliageSkyFill(bark, BARK_FILL, skyTint).mul(skyVisibility)
    .add(bark.mul(groundBounce).mul(foliageLight.fill).mul(facing).mul(low).mul(BARK_BOUNCE))
    .add(foliageLight.airColor.mul(foliageLight.fill).mul(treeAir()));
}

/**
 * Sky fill and floor bounce for scattered stones, attenuated on bright snow cover so
 * caps keep crisp shading, and by the canopy and contact over the stone (`DEF-10`:
 * a boulder under a closed wood no longer glows like one in a meadow).
 */
export function rockShadeEmission(stone, { snowCover = null, ambient = true } = {}) {
  const facing = normalWorld.y.negate().mul(0.5).add(0.5);
  const fillGain = snowCover ? mix(float(ROCK_FILL), float(0.42), snowCover.clamp(0, 1)) : float(ROCK_FILL);
  const bounceGain = snowCover ? mix(float(ROCK_BOUNCE), float(0.55), snowCover.clamp(0, 1)) : float(ROCK_BOUNCE);
  const { skyVisibility, groundBounce, skyTint } = receiverAmbient(ambient, 'rockAmbient');
  return foliageSkyFill(stone, fillGain, skyTint).mul(skyVisibility)
    .add(stone.mul(groundBounce).mul(foliageLight.fill).mul(facing).mul(bounceGain))
    .add(foliageLight.airColor.mul(foliageLight.fill).mul(treeAir()));
}

/**
 * Sky fill, ground-colour bounce and distance air in-scatter for understory plants,
 * shrubs and bush proxies so they sit in the same light and horizon haze as stones.
 *
 * The bounce is the WSC ground beside the plant (PR 9), as on stones and bark. Its
 * sky share is not dimmed by the canopy here: a plant at knee height lives in the
 * floor's light, and its contact's `groundLight` caps the fill at the floor's under a
 * canopy. Dimming it as well left shrubs at a fifth of the floor's fill, black blots.
 */
export function understorySurfaceEmission(plant, {
  blossom = false, ambient = true, ground = null, leaf = float(1), skyLift = 0,
} = {}) {
  const fill = visual.understoryFill.mul(blossom ? BLOSSOM_FILL : foliageCalibration.leafSkyFill);
  const bounce = visual.understoryBounce.mul(blossom ? BLOSSOM_BOUNCE : UNDERSTORY_BOUNCE);
  const facing = normalWorld.y.negate().mul(0.5).add(0.5).clamp(0, 1);
  const { groundBounce, skyTint } = ground
    ? { ...worldSurfaceAmbient(ground, foliageLight.groundColor), skyTint: canopySkyTint(foliageLight, { canopy: ground.canopy, family: 'understory' }) }
    : receiverAmbient(ambient, 'understoryAmbient');
  const sky = blossom ? float(1) : mix(float(1), crownSkyGain().add(skyLift), leaf);
  return foliageSkyFill(plant, fill, skyTint).mul(sky)
    .add(plant.mul(groundBounce).mul(foliageLight.fill).mul(facing).mul(bounce));
}

export function understoryShadeEmission(plant, options = {}) {
  return understorySurfaceEmission(plant, options).add(treeFoliageAtmosphereEmission(options.airRim));
}

/**
 * Shared sky fill, warm ground bounce and distance air in-scatter for settlements,
 * workshop buildings and placed structures so masonry, plaster, timber and roofs
 * share the soft-shaded atmospheric integration of the terrain's boulders.
 */
/** The light paving takes where it lies flat (no bounce faces down onto it): the ground light at a town wall's foot. */
export function pavingGroundFill(albedo) {
  return foliageSkyFill(albedo, pavingFillGain()).add(foliageLight.airColor.mul(foliageLight.fill).mul(treeAir()));
}

/** A town building's share of the sky fill and of the ground's bounce, live for tuning (`lighting.buildingFill`, `buildingBounce`). */
export const buildingShade = Object.freeze({
  fill: uniform(getSettlementVisualQualityConfig().lighting.buildingFill),
  bounce: uniform(getSettlementVisualQualityConfig().lighting.buildingBounce),
});

/** `ambient: false` keeps the plain hemisphere, for far stand-ins outside any WSC window. */
export function buildingShadeEmission(surface, {
  fill = buildingShade.fill,
  bounce = buildingShade.bounce,
  snowCover = null,
  ambient = true,
} = {}) {
  const facing = normalWorld.y.negate().mul(0.5).add(0.5);
  const fillGain = snowCover ? mix(float(fill), float(0.45), snowCover.clamp(0, 1)) : float(fill);
  const bounceGain = snowCover ? mix(float(bounce), float(0.55), snowCover.clamp(0, 1)) : float(bounce);
  // Spatial ambient as on stones (PR 9): a wall under trees loses sky, and the ground it
  // stands on (paving, soil, snow) colours the bounce.
  const settings = getSettlementVisualQualityConfig().lighting.spatialGroundBounce;
  let lighting;
  // Snow-coated kit surfaces already have their own fragment-stage response.
  if (settings.enabled && snowCover === null) {
    const sample = ambient ? sampleWorldSurfaceContextAt(positionWorld.xz) : null;
    const local = townSurfaceAmbient(sample, foliageLight.groundColor, settings);
    if (ambient) {
      const packed = varying(vec4(local.groundBounce, local.skyVisibility), 'buildingAmbient');
      const skyTint = canopySkyTint(foliageLight, { canopy: sample.canopy, family: 'building', varyingLabel: 'buildingCanopySky' });
      lighting = { groundBounce: packed.xyz, skyVisibility: packed.w, skyTint };
    } else lighting = { ...local, skyTint: null };
  } else lighting = receiverAmbient(ambient, 'buildingAmbient');
  const { skyVisibility, groundBounce, skyTint } = lighting;
  return foliageSkyFill(surface, fillGain, skyTint).mul(skyVisibility)
    .add(surface.mul(groundBounce).mul(foliageLight.fill).mul(facing).mul(bounceGain))
    .add(foliageLight.airColor.mul(foliageLight.fill).mul(treeAir()));
}
