import { float, materialAO, mix, positionGeometry, positionWorld, smoothstep, vec3 } from 'three/tsl';
import { environmentSurface } from '../../environment/EnvironmentLookNodes.js';
import { sampleWorldSurfaceContextVarying } from '../worldSurfaceContext/WorldSurfaceContextState.js';
import { applyWorldSurfaceContact } from '../worldSurfaceContext/WorldSurfaceContactNodes.js';
import { applyUnderstoryCharacter, plantCollarScale } from '../surfaceCharacter/understoryCharacter.js';
import { closeControl } from './closeFoliageSettings.js';
import { shadeUnderstoryVolume } from './authoredCrownShade.js';
import { understoryAirRim } from './crownEdge.js';
import { treeFoliageAtmosphereEmission, understorySurfaceEmission } from './foliageLight.js';
import { crownInteriorVisibilityNode } from './TreeFoliageSurface.js';
import { applyCanopyGatedLeafShadowTransmittance } from './understoryShadowTransmittance.js';
import { applyLeafTransmissionResponse } from './leafTransmissionResponse.js';
import { applyDistanceNormals } from './distanceNormals.js';

const INTERIOR_DEPTH = 0.55;
const DEFAULTS = Object.freeze({ newGrowth: 0.32, skyLift: 0.52, softness: 0.78 });
export const UNDERSTORY_FOOT_FILL = 0.7;

/** Only the local ground contact field deepens the foot. The ground light already accounts for canopy. */
export function understoryFootShade(baseRamp, groundContact) {
  const foot = float(0.86).sub(groundContact.contact.mul(0.26));
  return mix(foot, float(1), baseRamp);
}

/** Low mats have no interior. Full shrubs retain a soft sky floor. */
export function crownInteriorFloor(heightMeters) {
  const t = Math.min(1, Math.max(0, (heightMeters - 0.15) / (0.5 - 0.15)));
  return 1 - INTERIOR_DEPTH * t * t * (3 - 2 * t);
}

export function seatPlantNormal(material, baseT, groundContact) {
  material.foliageGroundNormalNode = groundContact.normal;
  material.foliageGroundNormalWeightNode = smoothstep(0.0, 0.4, baseT).oneMinus().mul(0.8).mul(groundContact.inside);
}

export function understorySettings(config) {
  const values = { ...DEFAULTS };
  for (const key of Object.keys(DEFAULTS)) {
    const value = config?.understory?.[key];
    if (value === undefined) continue;
    if (!Number.isFinite(value) || value < 0 || value > 1) throw new RangeError(`Invalid understory.${key}: expected a number in [0, 1]`);
    values[key] = value;
  }
  return values;
}

/** A rounded upper envelope with gently rising sides, including the low skirt. */
export function shrubNormal(bounds, height) {
  const center = vec3(...bounds.min.map((lo, i) => (lo + bounds.max[i]) / 2));
  const half = vec3(...bounds.min.map((lo, i) => Math.max(0.05, (bounds.max[i] - lo) / 2)));
  const rel = positionGeometry.sub(center).div(half);
  return vec3(rel.x, smoothstep(0.05, 1, height).mul(0.88).add(0.16), rel.z).normalize();
}

/** Fresh growth warms at the exposed tips. Sheltered leaves keep sky blue in their greens. */
export function growthTint(height, visibility, leaf, strength) {
  const tips = smoothstep(0.18, 0.96, height).mul(visibility);
  return mix(vec3(1), mix(vec3(0.78, 1.02, 1.38), vec3(1.65, 1.34, 0.86), tips), leaf.mul(strength));
}

export function lightUnderstory(material, {
  color, leaf, blossom, baseRamp, ground, contact, height, visibility = float(1), settings, airRim = null,
  responseClass = 'broadleaf', growth = null,
}) {
  const fill = understorySurfaceEmission(color, { blossom, ground, leaf, skyLift: settings.skyLift })
    .mul(mix(float(UNDERSTORY_FOOT_FILL), float(1), baseRamp))
    .mul(mix(float(0.32), float(1), visibility));
  const emission = contact ? contact.groundLight(fill, color) : fill;
  material.emissiveNode = material.emissiveNode ? material.emissiveNode.add(emission) : emission;
  material.foliageAtmosphereNode = treeFoliageAtmosphereEmission(airRim);
  material.foliageVisibilityNode = visibility;
  material.foliageTransmissionNode = (blossom ? float(0.16) : mix(float(0.02), float(0.22), leaf))
    .mul(mix(float(0.28), float(1), baseRamp)).mul(visibility);
  if (!blossom) {
    material.foliageWrapDiffuseNode = mix(float(0.08), float(0.32), leaf);
    material.foliageRimGlowNode = leaf.mul(0.14).mul(baseRamp);
    applyCanopyGatedLeafShadowTransmittance(material, ground, null, { height, family: 'understory' });
    // V03: the plant's class scales its transmission; young tips by the growth mask (off: no-op).
    applyLeafTransmissionResponse(material, responseClass, { growth, family: 'understory' });
  }
}

/** The fresh-growth mask `growthTint` warms: exposed tips, for V03's young response. */
export function understoryGrowthMask(height, visibility) {
  return smoothstep(0.18, 0.96, height).mul(visibility);
}

/** Shared by ground details, full shrubs and fallback lobe proxies in prototype coordinates. */
export function applyUnderstorySurface(material, {
  config, color, bounds, leaf, blossom = false, volumeWeight, cutoutAlpha = null,
  profile = 'understory', near = null, normalWeight = 1, biomeGrade = null, responseClass = 'broadleaf',
}) {
  const settings = understorySettings(config);
  const tone = !blossom && closeControl('tone')?.toneValues;
  if (tone) {
    settings.newGrowth = tone.newGrowth;
    settings.softness = tone.softness;
  }
  const ground = sampleWorldSurfaceContextVarying(positionWorld.xz, profile);
  const span = bounds ? Math.max(0.05, bounds.max[1] - bounds.min[1]) : 0.85;
  const height = bounds ? positionGeometry.y.sub(bounds.min[1]) : float(span);
  const local = height.div(span).clamp(0, 1);
  const terrain = positionWorld.y.sub(ground.height).div(Math.max(0.35, span)).clamp(0, 1);
  const base = mix(local, terrain, ground.validity);
  const baseRamp = smoothstep(0, 0.30, base);
  const share = bounds && !blossom ? (1 - crownInteriorFloor(span)) / INTERIOR_DEPTH : 0;
  let visibility = float(1);
  if (near?.foliageVisibilityNode) {
    visibility = near.foliageVisibilityNode;
    material.foliageShapeNormalNode = near.foliageShapeNormalNode;
    material.foliageNormalBlendNode = near.foliageNormalBlendNode;
    material.foliageCrownNormalNode = near.foliageCrownNormalNode ?? null;
  } else if (share > 0) {
    visibility = mix(float(1), crownInteriorVisibilityNode(bounds, 1 - INTERIOR_DEPTH), share);
    material.foliageShapeNormalNode = shrubNormal(bounds, local);
    material.foliageNormalBlendNode = mix(float(0.58), float(1), smoothstep(0.04, 0.36, local))
      .mul(share * normalWeight * settings.softness).clamp(0, 1);
    // V04: a shrub's lobe normal is both its cluster and its crown (off: no-op).
    applyDistanceNormals(material, material.foliageShapeNormalNode, 'shrub');
  }
  if (share > 0) {
    const volume = shadeUnderstoryVolume(color, { normalizedHeight: local, visibility, weight: volumeWeight * share });
    color = mix(color, volume, leaf).mul(growthTint(local, visibility, leaf, settings.newGrowth * share));
  }
  if (!blossom) color = applyUnderstoryCharacter(material, { color, leaf, height: local, visibility });
  // The dormant pigment and snow cap sit above leaf colour and beneath the soil collar.
  if (biomeGrade) color = biomeGrade(color);
  const contact = blossom ? null : applyWorldSurfaceContact({
    surface: { color }, wsc: ground, profile, fallbackHeight: height,
    mask: mix(float(1), float(0.62), leaf), applyAo: false, heightScale: plantCollarScale(),
  });
  const grounded = blossom ? color.mul(mix(float(0.82), float(1), baseRamp))
    : contact.color.mul(understoryFootShade(baseRamp, ground));
  const rim = cutoutAlpha ? understoryAirRim(cutoutAlpha, {
    cut: Math.max(0.32, material.alphaTest ?? 0.35), greenMask: leaf,
  }).mul(visibility).mul(baseRamp) : null;
  material.foliageBaseRampNode = baseRamp;
  material.foliageOriginalRimNode = rim;
  const surface = rim ? grounded.mul(rim.oneMinus()) : grounded;
  material.colorNode = config ? environmentSurface('understory', surface).color : surface;
  material.aoNode = (material.aoNode ?? materialAO).mul(visibility);
  if (!blossom) seatPlantNormal(material, base, ground);
  lightUnderstory(material, {
    color: grounded, leaf, blossom, baseRamp, ground, contact, height, visibility, settings, airRim: rim,
    responseClass, growth: understoryGrowthMask(local, visibility),
  });
}
