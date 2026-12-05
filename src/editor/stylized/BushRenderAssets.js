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
import { applySkywardNormal, applyUnderstoryCutoutFringe, cutoutFringe, foliageCutoutEdgeEnabled, foliageFringeLight, understoryShadeEmission } from './forest/foliageLight.js';
import { foliageMaterialClass } from './forest/FoliageNodeMaterial.js';
import { applyCanopyGatedLeafShadowTransmittance } from './forest/understoryShadowTransmittance.js';
import { crownInteriorVisibilityNode, crownPuffNormalNode } from './forest/TreeFoliageSurface.js';
import { applyCloudShadow } from './CloudShadow.js';
import { shadeUnderstoryVolume } from './forest/authoredCrownShade.js';
import { FITTED_BUSH_PROXY_LOBES } from './lod/bushProxyLobes.js';
import { createBushCardProxyGeometry, usesCardProxy } from './lod/bushCardProxy.js';
import { resolveBushProxyProfile, shrubFamilyProfile } from './flora/shrubFamilyProfiles.js';

export { resolveBushProxyProfile };
import { sampleWorldSurfaceContextVarying } from './worldSurfaceContext/WorldSurfaceContextState.js';
import { applyWorldSurfaceContact } from './worldSurfaceContext/WorldSurfaceContactNodes.js';

export const BUSH_CAST_SHADOW = false;
export const BUSH_PROXY_TRIANGLES = 100;

const DEFAULT_PROXY_COLOR = '#6d8a58';
const MIN_PROXY_EXTENT = 0.05;
const PROXY_FIT_MARGIN = 2e-7;
const WHITE_THRESHOLD = 0.92;
const WHITE_SPREAD = 0.05;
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
      biomeLook, bounds, softEdges: cutout, volumeWeight: shrubFamilyProfile(profile).volume,
    });
    const weight = shrubFamilyProfile(profile).crownNormal;
    if (weight !== 1 && material.foliageNormalBlendNode) {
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
    if (config) applyUnderstoryCutoutFringe(material);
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
  const family = shrubFamilyProfile(profile);
  const profileName = family.name;
  const proxyBounds = expandedProxyBounds(sourceGeometry);
  const layout = lobes?.length === family.lobes.length ? lobes : family.lobes;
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
  if (layout === lobes) {
    // Fitted lobes are already in the shrub's space (centred on its bounds, over its largest
    // extent): stretching their union to the box would fill an open fern's or cane's gaps.
    const center = proxyBounds.getCenter(new THREE.Vector3());
    const size = proxyBounds.getSize(new THREE.Vector3());
    geometry.scale(...Array(3).fill(Math.max(size.x, size.y, size.z)));
    geometry.translate(center.x, center.y, center.z);
  } else {
    fitGeometryToBounds(geometry, proxyBounds);
  }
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
  const volumeWeight = shrubFamilyProfile(profile).volume * (1 - floor) / 0.55;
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
  applyCanopyGatedLeafShadowTransmittance(material, groundContact, null, { height: localHeightM });
  seatPlantNormal(material, baseT, groundContact);
  if (nearInterior) {
    material.foliageShapeNormalNode = sourceMaterial.foliageShapeNormalNode;
    material.foliageNormalBlendNode = sourceMaterial.foliageNormalBlendNode;
  } else if (bounds && floor < 1) {
    material.foliageShapeNormalNode = crownPuffNormalNode(bounds, 0.34, 0.12);
    const crownShare = (1 - floor) / 0.55;
    material.foliageNormalBlendNode = mix(float(0.22), float(0.76), smoothstep(0.06, 0.38, heightMix))
      .mul(crownShare * shrubFamilyProfile(profile).crownNormal);
  }
  if (texturedCutout) {
    material.opacityNode = proxyTexel.a;
    material.alphaTest = Math.min(0.9, Math.max(0.24, (sourceMaterial.alphaTest ?? 0.35) * PROXY_ALPHA_TEST_SCALE));
    if (foliageCutoutEdgeEnabled()) {
      const fringe = cutoutFringe(proxyTexel.a, material.alphaTest).mul(proxyGreen).mul(interior);
      material.colorNode = material.colorNode.mul(fringe.oneMinus());
      material.emissiveNode = material.emissiveNode.add(foliageFringeLight(fringe));
    }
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
  if (usesCardProxy(prototype.scenePath)) return {
    geometry: createBushCardProxyGeometry(prototype.geometry, BUSH_PROXY_TRIANGLES),
    material: prototype.material,
    kind: 'bush-proxy',
    instanceBiomeLook: Boolean(prototype.instanceBiomeLook),
    height: prototype.height,
    prototypeId: `${prototype.prototypeId}-proxy`,
    proxyProfile: prototype.proxyProfile,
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
