import { meadowPatchOnPlant } from './understoryPatch.js';
import { applyJungleMist } from './ambient/jungleMistOutput.js';
import * as THREE from 'three/webgpu';
import {
  clamp,
  float,
  mix,
  positionGeometry,
  texture,
  uv,
  vec3,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { assignBushFoliageMaterialData } from '../../render/postprocessing/PostProcessingMaterialData.js';
import {
  applyUnderstoryPalette,
  authoredFoliageColor,
  biomeUnderstoryColor,
  cloneAuthoredNodeMaterial,
} from './AuthoredFoliageMaterial.js';
import { applyUnderstorySurface } from './forest/UnderstorySurface.js';
import { applyPlantMotion } from './PlantMotionNodes.js';
import { authoredGreenMask, gradeUnderstory, resolveFoliagePalette } from './forest/foliagePalette.js';
import { applySkywardNormal, applyUnderstoryCutoutFringe, foliageEdgeShare, foliageCutoutEdgeEnabled, foliageFringeLight, understoryShadeEmission } from './forest/foliageLight.js';
import { foliageMaterialClass } from './forest/FoliageNodeMaterial.js';
import { applyCloudShadow } from './CloudShadow.js';
import { FITTED_BUSH_PROXY_LOBES } from './lod/bushProxyLobes.js';
import { createBushSprayProxy } from './lod/bushSprayProxy.js';
import { createBushCardProxyGeometry, usesCardProxy } from './lod/bushCardProxy.js';
import { resolveBushProxyProfile, shrubFamilyProfile } from './flora/shrubFamilyProfiles.js';
import { applyFoliageReactiveResponse } from './forest/foliageReactive.js';

export { resolveBushProxyProfile };

export const BUSH_CAST_SHADOW = false;
export const BUSH_PROXY_TRIANGLES = 100;

const DEFAULT_PROXY_COLOR = '#6d8a58';
const MIN_PROXY_EXTENT = 0.05;
const PROXY_FIT_MARGIN = 2e-7;
const DRY_SHRUB_ROUGHNESS = 0.82;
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
    if ('roughness' in material) material.roughness = Math.max(DRY_SHRUB_ROUGHNESS, material.roughness);
    const family = shrubFamilyProfile(profile);
    applyUnderstoryPalette(material, config, tileId, 'auto', {
      biomeLook, bounds, softEdges: cutout, volumeWeight: family.volume, normalWeight: family.crownNormal,
    });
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
  return applyFoliageReactiveResponse(assignBushFoliageMaterialData(material), 'bush');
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
  let shadedColor;
  if (texturedCutout) {
    const graded = palette ? gradeUnderstory(proxySample, palette, proxyGreen) : proxySample;
    shadedColor = config ? mix(graded, meadowPatchOnPlant(graded, config), proxyGreen) : graded;
  } else {
    shadedColor = palette && bands ? gradedProxyBands(bands, palette, config)
      : (config ? meadowPatchOnPlant(ramp, config) : ramp);
  }
  if (texturedCutout) {
    material.opacityNode = proxyTexel.a;
    material.alphaTest = Math.min(0.9, Math.max(0.24, (sourceMaterial.alphaTest ?? 0.35) * PROXY_ALPHA_TEST_SCALE));
  }
  const family = shrubFamilyProfile(profile);
  applyUnderstorySurface(material, {
    config, color: shadedColor, leaf: proxyGreen ?? float(1), bounds, cutoutAlpha: proxyTexel?.a,
    biomeGrade: biomeLook ? biomeUnderstoryColor : null,
    profile: 'bushProxy', near: sourceMaterial, volumeWeight: family.volume, normalWeight: family.crownNormal,
  });
  if (texturedCutout) {
    if (foliageCutoutEdgeEnabled()) {
      const fringe = foliageEdgeShare(material, proxyTexel.a, material.alphaTest, proxyTexel.a, proxyGreen.mul(material.foliageVisibilityNode));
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
  return applyFoliageReactiveResponse(assignBushFoliageMaterialData(material), 'bush');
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
  const keepCards = usesCardProxy(prototype.scenePath);
  const sprays = !keepCards && prototype.material.map && prototype.proxyLobes
    ? createBushSprayProxy(prototype.geometry, BUSH_PROXY_TRIANGLES)
    : null;
  if (sprays || keepCards) return {
    geometry: sprays ?? createBushCardProxyGeometry(prototype.geometry, BUSH_PROXY_TRIANGLES),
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
