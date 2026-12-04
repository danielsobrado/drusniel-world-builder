import { meadowPatchOnPlant } from './understoryPatch.js';
import { applyJungleMist } from './ambient/jungleMistOutput.js';
import * as THREE from 'three/webgpu';
import {
  clamp,
  float,
  mix,
  positionGeometry,
  positionWorld,
  smoothstep,
  texture,
  uv,
  vec3,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { environmentSurface } from '../environment/EnvironmentLookNodes.js';
import { assignBushFoliageMaterialData } from '../../render/postprocessing/PostProcessingMaterialData.js';
import {
  applyUnderstoryPalette,
  authoredFoliageColor,
  biomeUnderstoryColor,
  cloneAuthoredNodeMaterial,
  crownInteriorFloor,
  seatPlantNormal,
  UNDERSTORY_FOOT_FILL,
  understoryFootShade,
} from './AuthoredFoliageMaterial.js';
import { applyPlantMotion } from './PlantMotionNodes.js';
import { authoredGreenMask, gradeUnderstory, resolveFoliagePalette } from './forest/foliagePalette.js';
import { applySkywardNormal, understoryShadeEmission } from './forest/foliageLight.js';
import { foliageMaterialClass } from './forest/FoliageNodeMaterial.js';
import { applyCanopyGatedLeafShadowTransmittance } from './forest/understoryShadowTransmittance.js';
import { crownInteriorVisibilityNode, crownPuffNormalNode } from './forest/TreeFoliageSurface.js';
import { applyCloudShadow } from './CloudShadow.js';
import { shadeUnderstoryVolume } from './forest/authoredCrownShade.js';
import { FITTED_BUSH_PROXY_LOBES } from './lod/bushProxyLobes.js';
import { sampleWorldSurfaceContextVarying } from './worldSurfaceContext/WorldSurfaceContextState.js';
import { applyWorldSurfaceContact } from './worldSurfaceContext/WorldSurfaceContactNodes.js';

export const BUSH_CAST_SHADOW = false;
export const BUSH_PROXY_TRIANGLES = 100;

const DEFAULT_PROXY_COLOR = '#6d8a58';
const MIN_PROXY_EXTENT = 0.05;
const PROXY_FIT_MARGIN = 2e-7;
const CROWN_NORMAL_WEIGHTS = Object.freeze({
  savannaThorn: 0.65,
  borealJuniper: 0.85,
  swampButtonbush: 0.75,
  uprightSapling: 0.85,
  lowMound: 0.75,
  tallCane: 0.55,
  broadleafCrown: 0.70,
});
/**
 * Each silhouette's share of the crown tone (shadeUnderstoryVolume): broad, dense
 * crowns have a cool core and a warm top; sparse thorn, cane and low mounds have
 * little inside to shade. Not the crown's full swing: a shrub is not a tree.
 */
export const SHRUB_VOLUME_WEIGHTS = Object.freeze({
  default: 0.6,
  broadleafCrown: 0.8,
  swampButtonbush: 0.7,
  uprightSapling: 0.6,
  borealJuniper: 0.55,
  lowMound: 0.45,
  savannaThorn: 0.35,
  tallCane: 0.3,
});
const WHITE_THRESHOLD = 0.92;
const WHITE_SPREAD = 0.05;
// Irregular asymmetrical multi-cluster arrangement: [x, y, z, scaleX, scaleY, scaleZ, rotX, rotY, rotZ]
// Every silhouette profile keeps exactly 5 icosahedron lobes (5 x 20 = BUSH_PROXY_TRIANGLES = 100).
const PROXY_LOBES = Object.freeze([
  Object.freeze([-0.34, -0.18, 0.12, 0.56, 0.42, 0.52, 0.15, 0.4, -0.2]),
  Object.freeze([0.32, -0.10, -0.14, 0.50, 0.52, 0.48, -0.18, 1.1, 0.14]),
  Object.freeze([0.10, 0.22, 0.06, 0.48, 0.56, 0.44, 0.12, 2.0, 0.10]),
  Object.freeze([-0.14, 0.06, -0.26, 0.42, 0.44, 0.46, -0.22, -0.8, 0.16]),
  Object.freeze([0.04, -0.24, 0.30, 0.44, 0.34, 0.40, 0.08, 0.9, -0.12]),
]);

export const BUSH_PROXY_PROFILES = Object.freeze({
  default: PROXY_LOBES,
  // Savanna thorn scrub: open center, vertically staggered flat-topped outer pads, sparser on one side.
  savannaThorn: Object.freeze([
    Object.freeze([0.66, 0.34, 0.14, 0.42, 0.16, 0.36, 0.08, 0.3, -0.14]),
    Object.freeze([0.16, 0.56, 0.60, 0.38, 0.17, 0.34, -0.10, 1.1, 0.12]),
    Object.freeze([-0.68, 0.06, -0.22, 0.44, 0.16, 0.36, 0.12, 2.2, -0.10]),
    Object.freeze([0.28, 0.22, -0.64, 0.40, 0.15, 0.34, -0.14, -0.7, 0.16]),
    Object.freeze([-0.42, 0.42, 0.48, 0.26, 0.13, 0.24, 0.10, 0.8, -0.12]),
  ]),
  // Boreal krummholz juniper: tall offset conifer spire, asymmetric mid shoulder, and low creeping runners.
  borealJuniper: Object.freeze([
    Object.freeze([0.26, 0.56, 0.14, 0.26, 0.56, 0.26, 0.06, 0.4, -0.10]),
    Object.freeze([-0.14, 0.12, 0.32, 0.34, 0.34, 0.32, -0.12, 1.3, 0.14]),
    Object.freeze([-0.58, -0.36, -0.16, 0.44, 0.18, 0.34, 0.10, 2.1, -0.08]),
    Object.freeze([0.52, -0.38, -0.38, 0.42, 0.17, 0.32, -0.08, -0.9, 0.12]),
    Object.freeze([-0.18, -0.40, 0.56, 0.38, 0.16, 0.30, 0.06, 0.7, -0.06]),
  ]),
  // Wetland buttonbush & willow: broken multi-cane crown with visible sky gaps between leaning clusters.
  swampButtonbush: Object.freeze([
    Object.freeze([0.52, 0.36, 0.22, 0.34, 0.36, 0.32, 0.18, 0.5, -0.22]),
    Object.freeze([-0.48, 0.48, -0.18, 0.32, 0.38, 0.30, -0.16, 1.4, 0.20]),
    Object.freeze([0.08, 0.54, -0.52, 0.30, 0.34, 0.28, 0.14, 2.3, 0.12]),
    Object.freeze([-0.22, -0.04, 0.56, 0.34, 0.32, 0.30, -0.20, -0.8, -0.14]),
    Object.freeze([0.36, -0.22, -0.24, 0.28, 0.30, 0.28, 0.12, 0.9, 0.16]),
  ]),
  // Upright conifer sapling: tiered conical crown tapering to an apical leader.
  uprightSapling: Object.freeze([
    Object.freeze([0.04, 0.62, -0.02, 0.26, 0.38, 0.26, 0.05, 0.4, -0.06]),
    Object.freeze([-0.22, 0.20, 0.18, 0.38, 0.34, 0.36, -0.10, 1.2, 0.08]),
    Object.freeze([0.24, 0.14, -0.16, 0.36, 0.32, 0.36, 0.08, 2.1, -0.10]),
    Object.freeze([-0.32, -0.30, -0.24, 0.46, 0.28, 0.44, -0.08, -0.7, 0.12]),
    Object.freeze([0.30, -0.34, 0.26, 0.48, 0.26, 0.44, 0.10, 0.9, -0.08]),
  ]),
  // Low sprawling mound (bilberry, small bramble, sagebrush, gorse): broad hugged-to-ground cushion.
  lowMound: Object.freeze([
    Object.freeze([-0.46, -0.16, 0.16, 0.54, 0.30, 0.46, 0.10, 0.3, -0.12]),
    Object.freeze([0.44, -0.14, -0.18, 0.52, 0.32, 0.44, -0.12, 1.4, 0.10]),
    Object.freeze([0.06, 0.16, 0.04, 0.50, 0.34, 0.48, 0.06, 2.2, 0.08]),
    Object.freeze([-0.14, -0.20, -0.44, 0.46, 0.26, 0.42, -0.14, -0.8, 0.10]),
    Object.freeze([0.16, -0.22, 0.42, 0.48, 0.26, 0.40, 0.08, 0.9, -0.10]),
  ]),
  // Tall arching cane clump (bamboo, ocotillo): narrow base widening into high fanning plumes.
  tallCane: Object.freeze([
    Object.freeze([0.02, -0.42, 0.00, 0.24, 0.44, 0.24, 0.04, 0.2, -0.05]),
    Object.freeze([0.36, 0.34, 0.18, 0.36, 0.34, 0.34, 0.14, 1.1, -0.18]),
    Object.freeze([-0.34, 0.42, -0.16, 0.34, 0.36, 0.32, -0.16, 2.0, 0.14]),
    Object.freeze([0.10, 0.54, -0.34, 0.32, 0.32, 0.30, 0.12, -0.9, 0.10]),
    Object.freeze([-0.16, 0.26, 0.38, 0.34, 0.30, 0.32, -0.12, 0.7, -0.14]),
  ]),
  // Broadleaf / dwarf palm rosette: wide flaring outer fronds/leaves radiating from a compact heart.
  broadleafCrown: Object.freeze([
    Object.freeze([0.54, 0.04, 0.18, 0.50, 0.26, 0.40, 0.12, 0.4, -0.20]),
    Object.freeze([-0.52, 0.10, -0.20, 0.48, 0.26, 0.42, -0.14, 1.5, 0.18]),
    Object.freeze([0.12, 0.28, -0.48, 0.46, 0.28, 0.40, 0.16, 2.4, 0.10]),
    Object.freeze([-0.18, 0.02, 0.52, 0.48, 0.24, 0.42, -0.18, -0.7, -0.12]),
    Object.freeze([0.04, 0.38, 0.06, 0.40, 0.32, 0.38, 0.08, 0.8, 0.06]),
  ]),
});

export function resolveBushProxyProfile(identifier = '') {
  const key = String(identifier ?? '').toLowerCase();
  if (key.includes('rooibos') || key.includes('savanna-thorn') || key.includes('didelta')) return 'savannaThorn';
  if (key.includes('juniper')) return 'borealJuniper';
  if (key.includes('buttonbush') || key.includes('willow')) return 'swampButtonbush';
  if (key.includes('taiga-sapling')) return 'uprightSapling';
  if (key.includes('bamboo') || key.includes('ocotillo')) return 'tallCane';
  if (key.includes('palm-shrub') || key.includes('hibiscus') || key.includes('rhododendron') || key.includes('pachira')) {
    return 'broadleafCrown';
  }
  if (key.includes('small_bush') || key.includes('bilberry') || key.includes('sagebrush') || key.includes('gorse')) {
    return 'lowMound';
  }
  return 'default';
}

/** The lobes fitted offline to this shrub mesh's leaf cards, or null for a hand-made profile. */
export function fittedBushProxyLobes(scenePath, meshIndex = 0) {
  const file = String(scenePath ?? '').split(/[\\/]/).pop();
  return FITTED_BUSH_PROXY_LOBES[`${file}#${meshIndex}`] ?? null;
}

function usesCutout(material) {
  return Boolean(
    material.map
    || material.alphaMap
    || material.transparent
    || (Number.isFinite(material.opacity) && material.opacity < 1),
  );
}

export function cloneBushMaterial(source, { config = null, height = 0, tileId = null, motion = 'woody-shrub', biomeLook = false, bounds = null, atlasColor = null, profile = 'default' } = {}) {
  if (!source?.isMaterial) throw new Error('Bush prototypes require an authored material.');
  const material = cloneAuthoredNodeMaterial(source, { lit: true });
  // The texture's measured quartiles (treeAtlasColors.js) under the colour factor, as
  // authoredFoliageColor samples it: the proxy grades them as this bush grades its texels.
  if (material.map && atlasColor) {
    const factor = new THREE.Color(material.color ?? '#ffffff');
    material.userData.proxyBands = atlasColor.map((band) => [...new THREE.Color().fromArray(band).multiply(factor).toArray(), band[3]]);
  }
  if (material.map?.colorSpace !== undefined) {
    material.map.colorSpace = THREE.SRGBColorSpace;
  }
  const cutout = usesCutout(material);
  if (config) {
    applyUnderstoryPalette(material, config, tileId, 'auto', {
      biomeLook, bounds, softEdges: cutout, volumeWeight: SHRUB_VOLUME_WEIGHTS[profile] ?? SHRUB_VOLUME_WEIGHTS.default,
    });
    const weight = CROWN_NORMAL_WEIGHTS[profile];
    if (weight !== undefined && material.foliageNormalBlendNode) {
      material.foliageNormalBlendNode = material.foliageNormalBlendNode.mul(weight);
    }
  } else {
    material.colorNode = authoredFoliageColor(material);
    material.emissiveNode = understoryShadeEmission(material.colorNode);
  }
  applyPlantMotion(material, { wind: config?.wind, height, profile: motion, groundConform: true });
  if (config) applySkywardNormal(material);
  material.side = THREE.DoubleSide;
  if (cutout) {
    material.alphaTest = Math.max(0.35, material.alphaTest ?? 0);
    material.transparent = false;
  }
  material.depthWrite = true;
  material.needsUpdate = true;
  applyJungleMist(material, config?.ambientEffects);
  return assignBushFoliageMaterialData(material);
}

/**
 * The near bush's colour as applyUnderstoryPalette grades it, averaged over its texture's
 * quartiles: the grade is nonlinear, so each band is graded and patched before averaging.
 */
function gradedProxyBands(bands, palette, config) {
  const local = bands.map(([r, g, b, green]) => {
    // The band's measured per-texel mask: its mean colour alone would read as earth.
    const mask = float(green);
    const graded = gradeUnderstory(vec3(r, g, b), palette, mask);
    return mix(graded, meadowPatchOnPlant(graded, config), mask);
  });
  return local.reduce((sum, band) => sum.add(band)).div(local.length);
}

function proxyColor(sourceMaterial, fallbackColor) {
  const fallback = new THREE.Color(fallbackColor ?? DEFAULT_PROXY_COLOR);
  const source = sourceMaterial?.color;
  if (!source?.isColor) return fallback;
  const minimum = Math.min(source.r, source.g, source.b);
  const maximum = Math.max(source.r, source.g, source.b);
  const looksLikeDefaultWhite = minimum >= WHITE_THRESHOLD && maximum - minimum <= WHITE_SPREAD;
  return looksLikeDefaultWhite ? fallback : source.clone();
}

function expandedProxyBounds(sourceGeometry) {
  sourceGeometry.computeBoundingBox();
  const sourceBounds = sourceGeometry.boundingBox;
  const center = sourceBounds.getCenter(new THREE.Vector3());
  const size = sourceBounds.getSize(new THREE.Vector3());
  size.set(
    Math.max(size.x, MIN_PROXY_EXTENT),
    Math.max(size.y, MIN_PROXY_EXTENT),
    Math.max(size.z, MIN_PROXY_EXTENT),
  );
  const half = size.multiplyScalar(0.5);
  return new THREE.Box3(center.clone().sub(half), center.clone().add(half));
}

export function fitGeometryToBounds(geometry, bounds) {
  geometry.computeBoundingBox();
  const current = geometry.boundingBox;
  const currentSize = current.getSize(new THREE.Vector3());
  const currentCenter = current.getCenter(new THREE.Vector3());
  const targetSize = bounds.getSize(new THREE.Vector3());
  const targetCenter = bounds.getCenter(new THREE.Vector3());
  geometry.translate(-currentCenter.x, -currentCenter.y, -currentCenter.z);
  geometry.scale(
    (targetSize.x + PROXY_FIT_MARGIN) / Math.max(MIN_PROXY_EXTENT, currentSize.x),
    (targetSize.y + PROXY_FIT_MARGIN) / Math.max(MIN_PROXY_EXTENT, currentSize.y),
    (targetSize.z + PROXY_FIT_MARGIN) / Math.max(MIN_PROXY_EXTENT, currentSize.z),
  );
  geometry.translate(targetCenter.x, targetCenter.y, targetCenter.z);
}

const PROXY_UV_RADIUS = 0.46;
/**
 * Proxy cutout threshold against the near shrub's: a lobe is a closed shell over sparse
 * leaf cards, so it needs a stricter cut than the cards to let as much sky through.
 */
const PROXY_ALPHA_TEST_SCALE = 1.3;

/**
 * Assigns undistorted per-triangle UVs inside `[0.04, 0.96]` on an icosahedron
 * lobe, deterministically rotated/flipped per face so every lobe shows varied
 * leaf clusters from the bush's own atlas without spherical pole pinching.
 */
function assignProxyLobeUvs(geometry, lobeIndex) {
  const positions = geometry.getAttribute('position');
  const triCount = Math.floor(positions.count / 3);
  const uvs = new Float32Array(positions.count * 2);
  for (let tri = 0; tri < triCount; tri += 1) {
    const step = (lobeIndex * 5 + tri) % 6;
    const baseAngle = step * (Math.PI / 3);
    const flip = ((lobeIndex + tri) & 1) === 1 ? -1 : 1;
    for (let corner = 0; corner < 3; corner += 1) {
      const angle = baseAngle + flip * corner * ((Math.PI * 2) / 3);
      const offset = (tri * 3 + corner) * 2;
      uvs[offset] = 0.5 + Math.cos(angle) * PROXY_UV_RADIUS;
      uvs[offset + 1] = 0.5 + Math.sin(angle) * PROXY_UV_RADIUS;
    }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geometry;
}

export function createBushProxyGeometry(sourceGeometry, { profile = 'default', lobes = null } = {}) {
  if (!sourceGeometry?.isBufferGeometry) {
    throw new Error('Bush proxy generation requires buffer geometry.');
  }
  const profileName = BUSH_PROXY_PROFILES[profile] ? profile : 'default';
  const proxyBounds = expandedProxyBounds(sourceGeometry);
  const layout = lobes?.length === BUSH_PROXY_PROFILES.default.length ? lobes : BUSH_PROXY_PROFILES[profileName];
  const parts = layout.map(([x, y, z, width, height, depth, rx, ry, rz], lobeIndex) => {
    const geometry = assignProxyLobeUvs(new THREE.IcosahedronGeometry(1, 0), lobeIndex);
    // Unit-sphere normals keep the lobe smooth where foliage normal blending is weak or absent.
    geometry.getAttribute('normal').array.set(geometry.getAttribute('position').array);
    geometry.scale(width, height, depth);
    geometry.rotateX(rx);
    geometry.rotateY(ry);
    geometry.rotateZ(rz);
    geometry.translate(x, y, z);
    return geometry;
  });
  const geometry = mergeGeometries(parts, false);
  parts.forEach((lobe) => lobe.dispose());
  fitGeometryToBounds(geometry, proxyBounds);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData.proxyKind = 'clustered-low-poly-canopy';
  geometry.userData.proxyProfile = profileName;
  geometry.userData.proxyLobesFitted = layout === lobes;
  return geometry;
}

export function createBushProxyMaterial(sourceMaterial, {
  color = DEFAULT_PROXY_COLOR,
  minimumHeight = 0,
  maximumHeight = 1,
  bounds = null,
  config = null,
  tileId = null,
  motion = 'woody-shrub',
  biomeLook = false,
  profile = 'default',
} = {}) {
  const value = proxyColor(sourceMaterial, color);
  const palette = config ? resolveFoliagePalette(config, tileId) : null;
  const bottom = (palette?.base ?? value.clone().multiplyScalar(0.72)).clone();
  const top = (palette?.tip ?? value.clone().lerp(new THREE.Color('#c8d48c'), 0.2)).clone();
  const height = Math.max(MIN_PROXY_EXTENT, maximumHeight - minimumHeight);
  const heightMix = clamp(positionGeometry.y.sub(float(minimumHeight)).div(float(height)), 0, 1);
  const sourceMap = sourceMaterial?.map ?? null;
  const texturedCutout = Boolean(sourceMap);
  const material = new (foliageMaterialClass(THREE.MeshLambertNodeMaterial))({
    flatShading: false,
    side: texturedCutout ? THREE.DoubleSide : THREE.FrontSide,
  });
  if (texturedCutout) {
    material.map = sourceMap;
    material.color.copy(sourceMaterial.color ?? new THREE.Color('#ffffff'));
  }
  const ramp = mix(
    vec3(bottom.r, bottom.g, bottom.b),
    vec3(top.r, top.g, top.b),
    heightMix,
  );
  // Sample the resident atlas directly in [0, 1] UV space (ignoring glTF's KHR_texture_transform
  // dequantization repeat on the near mesh, which would otherwise tile the leaf spray ~14x).
  const proxyTexel = texturedCutout ? texture(sourceMap, uv()) : null;
  const proxySample = proxyTexel?.rgb.mul(vec3(material.color.r, material.color.g, material.color.b));
  const proxyGreen = proxySample ? authoredGreenMask(proxySample) : null;
  const bands = sourceMaterial?.userData?.proxyBands;
  const shadedColor = texturedCutout
    ? (() => {
      const graded = palette ? gradeUnderstory(proxySample, palette, proxyGreen) : proxySample;
      const local = config ? mix(graded, meadowPatchOnPlant(graded, config), proxyGreen) : graded;
      return biomeLook ? biomeUnderstoryColor(local) : local;
    })()
    : (() => {
      const local = palette && bands
        ? gradedProxyBands(bands, palette, config)
        : (config ? meadowPatchOnPlant(ramp, config) : ramp);
      return biomeLook ? biomeUnderstoryColor(local) : local;
    })();
  // The same crown interior shade as the near bush, so the LOD swap keeps its depth:
  // in the light (AO, sun visibility, fill), not in the albedo.
  const nearInterior = sourceMaterial?.foliageVisibilityNode;
  // Both representations use prototype-space bounds, so the near crown nodes work on the fitted proxy.
  const floor = crownInteriorFloor(height);
  const interior = nearInterior ?? (bounds && floor < 1 ? crownInteriorVisibilityNode(bounds, floor) : float(1));
  // The near bush's crown tone at the same height and visibility (leaves only, as there).
  const volumeWeight = (SHRUB_VOLUME_WEIGHTS[profile] ?? SHRUB_VOLUME_WEIGHTS.default) * (1 - floor) / 0.55;
  const volumeColor = bounds
    ? mix(shadedColor, shadeUnderstoryVolume(shadedColor, { normalizedHeight: heightMix, visibility: interior, weight: volumeWeight }), proxyGreen ?? float(1))
    : shadedColor;
  const groundContact = sampleWorldSurfaceContextVarying(positionWorld.xz, 'bushProxy');
  const localHeightM = positionGeometry.y.sub(float(minimumHeight));
  const worldHeightT = positionWorld.y.sub(groundContact.height).div(Math.max(0.35, height)).clamp(0, 1);
  const baseT = mix(heightMix, worldHeightT, groundContact.validity);
  const baseRamp = smoothstep(0.0, 0.30, baseT);
  const baseAo = understoryFootShade(baseRamp, groundContact);
  const contact = applyWorldSurfaceContact({
    surface: { color: volumeColor },
    wsc: groundContact,
    profile: 'bushProxy',
    fallbackHeight: localHeightM,
    ...(proxyGreen ? { mask: mix(float(1), float(0.62), proxyGreen) } : {}),
    applyAo: false,
  });
  const groundedProxy = contact.color.mul(baseAo);
  material.colorNode = config ? environmentSurface('understory', groundedProxy).color : groundedProxy;
  material.emissiveNode = contact.groundLight(understoryShadeEmission(groundedProxy)
    .mul(mix(float(UNDERSTORY_FOOT_FILL), float(1.0), baseRamp)).mul(interior), groundedProxy);
  material.aoNode = interior;
  material.foliageVisibilityNode = interior;
  const leaf = proxyGreen ?? float(1);
  material.foliageTransmissionNode = mix(float(0.02), float(0.22), leaf).mul(mix(float(0.28), float(1.0), baseRamp));
  material.foliageWrapDiffuseNode = mix(float(0.08), float(0.32), leaf);
  material.foliageRimGlowNode = leaf.mul(0.14).mul(baseRamp);
  applyCanopyGatedLeafShadowTransmittance(material, groundContact);
  seatPlantNormal(material, baseT, groundContact);
  if (nearInterior) {
    material.foliageShapeNormalNode = sourceMaterial.foliageShapeNormalNode;
    material.foliageNormalBlendNode = sourceMaterial.foliageNormalBlendNode;
  } else if (bounds && floor < 1) {
    material.foliageShapeNormalNode = crownPuffNormalNode(bounds, 0.34, 0.12);
    const crownShare = (1 - floor) / 0.55;
    material.foliageNormalBlendNode = mix(float(0.22), float(0.76), smoothstep(0.06, 0.38, heightMix))
      .mul(crownShare * (CROWN_NORMAL_WEIGHTS[profile] ?? 1));
  }
  if (texturedCutout) {
    material.opacityNode = proxyTexel.a;
    material.alphaTest = Math.min(0.9, Math.max(0.24, (sourceMaterial.alphaTest ?? 0.35) * PROXY_ALPHA_TEST_SCALE));
    material.userData.proxyTexturedCutout = true;
  }
  material.transparent = false;
  material.depthWrite = true;
  applyPlantMotion(material, { wind: config?.wind, height, profile: motion, groundConform: true, contactProfile: 'bushProxy' });
  if (config) applySkywardNormal(material, proxyTexel?.rgb);
  applyCloudShadow(material, config?.sky);
  applyJungleMist(material, config?.ambientEffects);
  return assignBushFoliageMaterialData(material);
}

export function createBushProxyPrototype(prototype, options = {}) {
  if (!prototype?.geometry || !prototype?.material) {
    throw new Error('Bush proxy generation requires a complete prototype.');
  }
  if (prototype.proxyGeometry && prototype.proxyMaterial) return {
    geometry: prototype.proxyGeometry,
    material: prototype.proxyMaterial,
    kind: 'bush-proxy',
    instanceBiomeLook: false,
    height: prototype.height,
    prototypeId: `${prototype.prototypeId ?? prototype.id}-proxy`,
  };
  const bounds = expandedProxyBounds(prototype.geometry);
  const profile = options.profile ?? prototype.proxyProfile ?? resolveBushProxyProfile(
    options.assetId ?? prototype.assetId ?? prototype.scenePath ?? prototype.prototypeId,
  );
  return {
    geometry: createBushProxyGeometry(prototype.geometry, { profile, lobes: options.lobes ?? prototype.proxyLobes }),
    material: createBushProxyMaterial(prototype.material, {
      ...options,
      profile,
      motion: prototype.material.userData.plantMotionProfile,
      minimumHeight: bounds.min.y,
      maximumHeight: bounds.max.y,
      bounds: { min: bounds.min.toArray(), max: bounds.max.toArray() },
    }),
    kind: 'bush-proxy',
    instanceBiomeLook: Boolean(options.biomeLook),
    height: prototype.height,
    prototypeId: `${prototype.prototypeId}-proxy`,
    proxyProfile: profile,
  };
}
