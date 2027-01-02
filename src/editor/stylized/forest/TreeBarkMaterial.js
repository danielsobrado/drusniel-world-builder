import * as THREE from 'three/webgpu';
import { attribute, context, dot, mix, normalGeometry, normalViewGeometry, positionGeometry, positionView, texture, uv, vec3 } from 'three/tsl';
import { authoredTexture } from '../AuthoredTextureNode.js';
import { coatDetailFade, perturbByHeight } from '../../../render/materials/surfaceLayers/PbrCoatBlend.js';
import { surfaceCoatings } from '../surfaceCoatings/SurfaceCoatingConfig.js';
import { applyBarkWeathering } from '../barkWeathering.js';
import { gradeBark, resolveBarkGrade } from './barkGrade.js';
import { treeBarkEmission } from './foliageLight.js';
import { groundLitEmission } from '../worldSurfaceContext/WorldSurfaceContactNodes.js';
import { treeBendPosition } from './treeSway.js';
import { addTreeEmission, createTreeSurfaceMaterial } from './TreeSurfaceMaterial.js';
import { resolveTreeBarkSettings } from './treeSurfaceSettings.js';
import { foliageMaterialClass } from './FoliageNodeMaterial.js';
import { barkParallax } from './BarkParallax.js';
import { applyTreeBarkWetSurface } from './TreeWetSurface.js';
import { meanVertexColor } from './meanVertexColor.js';
import { BARK_PROFILE_COLORS } from '../lod/treeAtlasColors.js';
import { applySunGapOutdoorSolid } from './understoryShadowTransmittance.js';

const colorNode = value => vec3(...new THREE.Color(value).toArray());

/** How a bark-profile pair dresses the source colour: albedo gain and share, and the height's shade range. */
const PROFILE_ALBEDO_GAIN = 1.38;
const PROFILE_ALBEDO_SHARE = 0.72;
const PROFILE_HEIGHT_SHADE = [0.64, 0.48];
const FALLBACK_PROFILE_COLOR = '#6b4a30';

function profileBaseColor(source, sourceMap = null) {
  const color = source?.color;
  if (!color) return FALLBACK_PROFILE_COLOR;
  // A textured glTF bark leaves baseColorFactor at white (#ffffff) as a map multiplier;
  // mixing 28% pure white into a bark profile lifts dark crevices to chalky grey.
  if (sourceMap || source?.map) {
    const resolved = color.isColor ? color : new THREE.Color(color);
    if (resolved.r >= 0.95 && resolved.g >= 0.95 && resolved.b >= 0.95) return FALLBACK_PROFILE_COLOR;
  }
  return color;
}

/**
 * The near trunk's mean colour before its grade, for its proxy: the profile pair's
 * measured mean (BARK_PROFILE_COLORS) dressed as the shader dresses it, else the
 * atlas's quartile means times the source colour. Null when neither is measured.
 */
export function authoredBarkMean({ source, sourceMap = null, barkTextures, atlasColor, profileColors = BARK_PROFILE_COLORS }) {
  if (barkTextures) {
    const stats = profileColors?.[barkTextures.profile];
    if (!stats) return null;
    const shade = stats.height * PROFILE_HEIGHT_SHADE[0] + PROFILE_HEIGHT_SHADE[1];
    return new THREE.Color(profileBaseColor(source, sourceMap))
      .lerp(new THREE.Color().fromArray(stats.decoded).multiplyScalar(PROFILE_ALBEDO_GAIN), PROFILE_ALBEDO_SHARE)
      .multiplyScalar(shade);
  }
  const color = new THREE.Color(source?.color ?? '#ffffff');
  if (!(sourceMap ?? source?.map)) return color;
  if (!atlasColor) return null;
  const mean = atlasColor.reduce((sum, band) => sum.add(new THREE.Color().fromArray(band)), new THREE.Color(0, 0, 0))
    .multiplyScalar(1 / atlasColor.length);
  return color.multiply(mean);
}

/** Metres from a painted bark's darkest fissure to its palest plate. */
const PAINTED_BARK_RELIEF = 0.015;

/** tan of the steepest tilt the height bump may add: about 31°. */
const MAX_BUMP_SLOPE = 0.6;

export function barkBumpNormal(height) {
  // Capped: a scanned bark's height steps a third of its range between texels,
  // which is a 70° tilt at 2.4 mm a texel, and the screen derivative is per 2x2
  // quad. Uncapped, near trunks drew as black-and-white blocks where the normal
  // tipped past the light (2026-11-12 captures, core-rainforest and core-taiga).
  return perturbByHeight(normalViewGeometry, height, MAX_BUMP_SLOPE);
}

/** Packed RG normals decoded in each projection's derivative tangent frame. */
export function barkPackedNormal(packed, coords) {
  const n = normalViewGeometry, px = positionView.dFdx(), py = positionView.dFdy();
  const dx = coords.dFdx(), dy = coords.dFdy();
  const tx = py.cross(n), ty = n.cross(px);
  const t = tx.mul(dx.x).add(ty.mul(dy.x)), b = tx.mul(dx.y).add(ty.mul(dy.y));
  const scale = t.dot(t).max(b.dot(b)).max(1e-8).inverseSqrt();
  const xy = packed.rg.mul(2).sub(1);
  const z = xy.dot(xy).oneMinus().max(0.001).sqrt();
  return t.mul(xy.x).add(b.mul(xy.y)).mul(scale).add(n.mul(z)).normalize();
}

/** Both projection and blend weights stay in the undeformed prototype frame. */
export function sampleTreeBark(map, scale) {
  const weights = normalGeometry.abs().div(normalGeometry.abs().dot(vec3(1)).max(1e-5));
  return texture(map, positionGeometry.zy.mul(scale)).mul(weights.x)
    .add(texture(map, positionGeometry.zx.mul(scale)).mul(weights.y))
    .add(texture(map, positionGeometry.xy.mul(scale)).mul(weights.z));
}

function finishBark(material, { barkWeathering, barkGrade, sway, surface }) {
  material.colorNode = gradeBark(material.colorNode, resolveBarkGrade(barkGrade));
  applyBarkWeathering(material, { settings: barkWeathering });
  applyTreeBarkWetSurface(material, surface);
  if (sway?.time) material.positionNode = treeBendPosition(sway);
  material.userData.barkLighting = true;
  material.userData.treeBarkSurface = surface;
  // V02: the moving gap field reaches the lower trunk as it reaches the floor (off: untouched).
  applySunGapOutdoorSolid(material, 'bark');
  return addTreeEmission(
    material,
    groundLitEmission(material, treeBarkEmission(material.colorNode, { height: material.treeGroundHeightNode ?? positionGeometry.y }), material.colorNode),
  );
}

function pbrBarkMaterial(source, surface) {
  if (!surface.enabled || source?.isMeshStandardMaterial || source?.isMeshStandardNodeMaterial) return createTreeSurfaceMaterial(source);
  const material = new (foliageMaterialClass(THREE.MeshStandardNodeMaterial))({ roughness: surface.roughness });
  // Lambert/unlit sources have no PBR roughness. Retain their common authored
  // channels without copying undefined PBR fields over the Standard defaults.
  for (const key of ['map', 'normalMap', 'normalMapType', 'bumpMap', 'bumpScale', 'aoMap', 'aoMapIntensity', 'emissiveMap', 'emissiveIntensity',
    'alphaMap', 'opacity', 'alphaTest', 'side', 'flatShading', 'normalNode', 'emissiveNode']) {
    if (source?.[key] !== undefined) material[key] = source[key];
  }
  if (source?.normalScale) material.normalScale.copy(source.normalScale);
  if (source?.emissive) material.emissive.copy(source.emissive);
  return material;
}

function barkProjection(textures, scale, surface) {
  const weights = normalGeometry.abs().div(normalGeometry.abs().dot(vec3(1)).max(1e-5));
  // Y-up on both X (zy) and Z (xy) walls so vertical bark fissures never rotate 90° sideways on ±X faces.
  const coordinates = [positionGeometry.zy, positionGeometry.zx, positionGeometry.xy].map(coord => coord.mul(scale));
  const relief = coordinates.map(coord => surface.enabled && surface.parallax.enabled
    ? barkParallax(textures.albedoHeight, coord, 'a', surface.parallax) : { uv: coord, shadow: null });
  const cache = new Map();
  const samples = map => {
    // Gradients from the unshifted projection: the relief shift is a per-pixel
    // loop result, and its screen derivatives are noise within each 2x2 quad.
    if (!cache.has(map)) cache.set(map, relief.map((item, i) => texture(map, item.uv)
      .grad(coordinates[i].dFdx(), coordinates[i].dFdy())));
    return cache.get(map);
  };
  const sample = map => {
    const taps = samples(map);
    return taps[0].mul(weights.x).add(taps[1].mul(weights.y)).add(taps[2].mul(weights.z));
  };
  const shadow = relief[0].shadow
    ? relief[0].shadow.mul(weights.x).add(relief[1].shadow.mul(weights.y)).add(relief[2].shadow.mul(weights.z)) : null;
  return { sample, samples, shadow, coordinates, weights };
}

export function createAuthoredTrunkMaterial({
  source, sourceMap = null, barkTextures = null, barkScale = 0.8,
  barkWeathering = null, barkGrade = null, sway = null, vertexColor = false,
  config = null, atlasColor = null, geometry = null,
}) {
  const surface = resolveTreeBarkSettings(config?.trees);
  let material;
  if (!barkTextures) {
    material = pbrBarkMaterial(source, surface);
    material.map = sourceMap ?? source?.map ?? null;
    const base = colorNode(source?.color ?? '#ffffff');
    const triplanarColorOnly = Boolean(
      material.map && !source?.bumpMap && !source?.normalMap && !source?.roughnessMap && !source?.aoMap,
    );
    if (triplanarColorOnly) {
      // Color-only donor bark (e.g. meadow trees) compresses V on branches; triplanar object-space
      // projection with Y-up on both X/Z walls keeps bark grain crisp and unstretched at any angle.
      const weights = normalGeometry.abs().div(normalGeometry.abs().dot(vec3(1)).max(1e-5));
      const sampled = texture(material.map, positionGeometry.zy.mul(barkScale)).mul(weights.x)
        .add(texture(material.map, positionGeometry.zx.mul(barkScale)).mul(weights.y))
        .add(texture(material.map, positionGeometry.xy.mul(barkScale)).mul(weights.z));
      material.colorNode = sampled.rgb.mul(base);
      // A painted bark darkens into its fissures, so its own light and dark is its relief: no second map or tap.
      const height = dot(sampled.rgb, vec3(0.2126, 0.7152, 0.0722)).max(0).sqrt();
      material.normalNode = barkBumpNormal(height.mul(PAINTED_BARK_RELIEF).mul(coatDetailFade(surfaceCoatings().detail)));
      material.treeBarkHeightNode = height.mul(1.6).clamp(0, 1);
    } else {
      material.colorNode = material.map ? authoredTexture(material.map).rgb.mul(base) : base;
    }
    const heightMap = source?.bumpMap;
    // Keep the loader's independent map transforms. Displace the common base UV
    // before each texture applies its own KHR_texture_transform matrix.
    const sameUv = [material.map, material.normalMap, material.roughnessMap, material.aoMap]
      .filter(Boolean).every(map => map.channel === heightMap?.channel);
    if (surface.enabled && surface.parallax.enabled && heightMap && sameUv && !material.contextNode) {
      const relief = barkParallax(heightMap, uv(heightMap.channel), 'r', surface.parallax, { authoredTransform: true });
      material.contextNode = context({ getUV: mapNode => mapNode.value.channel === heightMap.channel ? relief.uv : null });
      material.treeSurfaceShadowNode = relief.shadow;
      material.treeBarkHeightNode = authoredTexture(heightMap).r;
    }
  } else {
    const projection = barkProjection(barkTextures, barkScale, surface);
    const albedoHeight = projection.sample(barkTextures.albedoHeight);
    const normalRoughness = projection.sample(barkTextures.normalRoughness);
    const decodedAlbedo = albedoHeight.rgb.mul(albedoHeight.rgb);
    material = new (foliageMaterialClass(THREE.MeshStandardNodeMaterial))({ side: source?.side ?? THREE.FrontSide });
    material.colorNode = mix(colorNode(profileBaseColor(source, sourceMap)), decodedAlbedo.mul(PROFILE_ALBEDO_GAIN), PROFILE_ALBEDO_SHARE)
      .mul(albedoHeight.a.mul(PROFILE_HEIGHT_SHADE[0]).add(PROFILE_HEIGHT_SHADE[1]));
    const samples = projection.samples(barkTextures.normalRoughness).map((packed, i) => barkPackedNormal(packed, projection.coordinates[i]));
    const packedNormal = samples[0].mul(projection.weights.x).add(samples[1].mul(projection.weights.y)).add(samples[2].mul(projection.weights.z));
    material.normalNode = packedNormal.add(barkBumpNormal(albedoHeight.a.mul(0.048)).sub(normalViewGeometry)).normalize();
    material.treeSurfaceShadowNode = projection.shadow;
    material.treeBarkHeightNode = albedoHeight.a;
    material.roughnessNode = normalRoughness.b;
    material.metalness = 0;
  }
  if (vertexColor) material.colorNode = material.colorNode.mul(attribute('color', 'vec3'));
  // Read by the proxy trunk (StylizedProxyGeometry.js), which grades it as this trunk is graded.
  const mean = authoredBarkMean({ source, sourceMap, barkTextures, atlasColor });
  if (mean) material.userData.proxyBark = (vertexColor ? mean.multiply(meanVertexColor(geometry)) : mean).toArray();
  return finishBark(material, { barkWeathering, barkGrade, sway, surface });
}

export function createStylizedTrunkMaterial({ textures, config, palette = null, sway = null, barkWeathering = null }) {
  const value = key => palette?.[key] ?? config.trees[key];
  const surface = resolveTreeBarkSettings(config.trees);
  const reliefCoords = surface.enabled && surface.parallax.enabled
    ? barkParallax(textures.height, uv().mul(config.trees.barkScale), 'r', surface.parallax) : null;
  const baseCoords = uv().mul(config.trees.barkScale);
  const coords = reliefCoords?.uv ?? baseCoords;
  // As in barkProjection: mip selection from the unshifted coordinates.
  const tap = map => reliefCoords ? texture(map, coords).grad(baseCoords.dFdx(), baseCoords.dFdy()) : texture(map, coords);
  const bark = tap(textures.color).rgb;
  const ao = tap(textures.ao).r;
  const relief = tap(textures.height).r;
  const material = surface.enabled
    ? new (foliageMaterialClass(THREE.MeshStandardNodeMaterial))({ roughness: surface.roughness })
    : new THREE.MeshLambertNodeMaterial();
  material.treeSurfaceShadowNode = reliefCoords?.shadow ?? null;
  material.treeBarkHeightNode = relief;
  material.colorNode = mix(bark, colorNode(value('barkTint')), value('barkTintStrength'))
    .mul(mix(1, ao, config.trees.barkAoStrength))
    .mul(mix(0.82, 1.18, relief.mul(config.trees.barkRelief)))
    .mul(value('barkBrightness'));
  material.normalNode = barkBumpNormal(relief.mul(0.045 * config.trees.barkRelief));
  return finishBark(material, { barkWeathering, barkGrade: config.trees.barkGrade, sway, surface });
}
