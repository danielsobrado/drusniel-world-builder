import * as THREE from 'three/webgpu';
import { attribute, dot, float, materialRoughness, mix, mx_noise_float, normalWorld, positionGeometry, positionWorld, sin, smoothstep, vec3 } from 'three/tsl';
import { surfaceWetnessUniform } from '../weather/surfaceWetness.js';
import { LOOK_SNOW_STEPS } from '../biomes/BiomeLooks.js';
import { authoredTexture } from './AuthoredTextureNode.js';
import { authoredGreenMask, gradePlantPart, resolveFoliagePalette } from './forest/foliagePalette.js';
import { applyUnderstorySurface } from './forest/UnderstorySurface.js';
import { foliageMaterialClass } from './forest/FoliageNodeMaterial.js';
import { applyCloudShadow } from './CloudShadow.js';
import { meadowPatchOnPlant } from './understoryPatch.js';
import { worldNoiseField } from './worldNoise.js';
import { WORLD_NOISE_LAYERS } from './worldNoiseLayout.js';
import { stormSnowCoverAt } from '../weather/storm/snowField/snowFieldState.js';

/** Fresh snow on a plant, under the fill light plants emit: level with snow on the ground. */
const STORM_SNOW = vec3(0.64, 0.69, 0.76);
/** Roughness of a fully rain-wet leaf. */
const WET_LEAF_ROUGHNESS = 0.34;

export { crownInteriorFloor, seatPlantNormal, UNDERSTORY_FOOT_FILL, understoryFootShade } from './forest/UnderstorySurface.js';

/**
 * Share of the crown tone (shadeUnderstoryVolume) a ground plant takes, before its
 * height scales it: ferns and tall herbs have a little crown, not a shrub's.
 */
export const GROUND_PLANT_VOLUME_WEIGHT = 0.35;

/** Clone authored channels into a node material before assigning foliage nodes. */
export function cloneAuthoredNodeMaterial(source, { lit = false } = {}) {
  let material;
  const promote = lit && (source.isMeshBasicMaterial || source.isMeshBasicNodeMaterial);
  if (promote) material = new THREE.MeshLambertNodeMaterial();
  else if (source.isNodeMaterial) material = source.clone();
  else if (source.isMeshPhysicalMaterial) material = new THREE.MeshPhysicalNodeMaterial();
  else if (source.isMeshStandardMaterial) material = new THREE.MeshStandardNodeMaterial();
  else if (source.isMeshPhongMaterial) material = new THREE.MeshPhongNodeMaterial();
  else if (source.isMeshLambertMaterial) material = new THREE.MeshLambertNodeMaterial();
  else if (source.isMeshBasicMaterial) material = new THREE.MeshBasicNodeMaterial();
  else material = new THREE.MeshStandardNodeMaterial();
  if (promote || !source.isNodeMaterial) material.copy(source);
  if (lit) material = new (foliageMaterialClass(material.constructor))().copy(material);
  // Several authored plant GLBs declare KHR_materials_unlit. Their albedo and
  // cutouts belong to the asset; their lighting belongs to the outdoor scene.
  if (promote) material.lights = true;
  // Plants are dielectric. glTF's default metallicFactor is 1, so a bush GLB that
  // never set it lost its diffuse term and took no sun, only sky fill (2026-11-24).
  // A small authored value is a deliberate sheen and stays.
  if (lit && material.metalness > 0.5) {
    material.metalness = 0;
    material.metalnessMap = null;
  }
  // NodeMaterial.copy skips inherited accessors such as Material.alphaTest.
  // Keep the authored cutoff when adding output effects or foliage nodes.
  material.alphaTest = source.alphaTest ?? 0;
  return material;
}

export function authoredFoliageColor(material) {
  const value = new THREE.Color(material.color ?? '#ffffff');
  const base = vec3(value.r, value.g, value.b);
  if (material.map) return authoredTexture(material.map).rgb.mul(base);
  const heightGrad = smoothstep(0.0, 0.72, positionGeometry.y);
  const ribPhase = positionGeometry.x.mul(38).add(positionGeometry.z.mul(38)).add(positionGeometry.y.mul(14));
  const ribs = sin(ribPhase).mul(0.5).add(0.5);
  const mottle = mx_noise_float(positionGeometry.mul(9.5)).mul(0.5).add(0.5);
  const shade = mix(float(0.42), float(1.48), heightGrad.mul(0.68).add(ribs.mul(0.18)).add(mottle.mul(0.14)));
  return base.mul(shade);
}

/**
 * The biome's understory look (biome-looks `understory`), per instance: greyed
 * toward its own luminance by its saturation, then tinted by rgb. A shrub
 * shared by several biomes otherwise wore one biome's green in all of them.
 *
 * In snow country the leaves and bark facing the sky carry snow, broken in
 * clumps, as shrubs and logs do in Community Shaders' snow cover. `w` packs
 * saturation + 4 * snow steps (BiomeLooks LOOK_SNOW_STEPS).
 */
export function biomeUnderstoryColor(color) {
  const look = attribute('instanceBiomeLook', 'vec4');
  const snowSteps = look.w.div(4).floor();
  const saturation = look.w.sub(snowSteps.mul(4));
  const tinted = mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, saturation).mul(look.xyz);
  // Snow clumps from the mottle of the world noise (one tap; it was a 3D Perlin
  // on every understory pixel, snow or not).
  const clumps = worldNoiseField(WORLD_NOISE_LAYERS.meso)(positionWorld.xz.add(positionWorld.y).div(2.6)).g;
  // A trace of snow switches it off, as on the rocks (snowDeposition): taiga's 0.1
  // mixed 13% white into dark leaves, which in linear light doubled their value
  // and drew every shrub, plant and log there pale blue (2026-11-12 captures).
  const depth = snowSteps.div(LOOK_SNOW_STEPS);
  // Shift remaining summer foliage on deep snow toward dormant winter umber/bark
  // so bushes never read as green summer shrubs spray-painted white.
  const dormant = depth.smoothstep(0.32, 0.85);
  const luma = dot(tinted, vec3(0.2126, 0.7152, 0.0722));
  const winterBark = vec3(0.34, 0.25, 0.19).mul(luma.mul(1.85).clamp(0.45, 1.35));
  const seasonal = mix(tinted, winterBark, dormant.mul(0.82));
  const up = normalWorld.y.add(clumps.sub(0.5).mul(0.45));
  const cap = smoothstep(0.22, 0.62, up)
    .mul(depth.mul(1.15).clamp(0, 1)).mul(depth.smoothstep(0.16, 0.42));
  const wintry = mix(seasonal, vec3(0.90, 0.94, 0.98), cap.mul(0.88));
  // A storm's snow lies on shrubs, plants and logs as on the ground and crowns round them. It
  // covers leaves without turning them: only the biome's winter does. It lies in lumps with
  // leaf between them, as on a crown (canopySnowCap): all over, a shrub read as plaster, and
  // as a thin even film it read as dust.
  const p = positionWorld;
  const lumps = p.x.mul(9.1).add(p.y.mul(5.3)).sin().mul(p.z.mul(8.3).add(p.y.mul(11.7)).sin());
  const storm = stormSnowCoverAt(p.xz);
  const lying = smoothstep(0.1, 0.95, up.add(lumps.mul(0.5)).sub(0.12)).mul(storm).mul(0.85);
  return mix(wintry, STORM_SNOW, lying.mul(cap.oneMinus()));
}

/**
 * Green leaves share the meadow/canopy ramp; flowers, bark and stone retain their pigment.
 * `biomeLook` reads the instance's understory look; its mesh must carry
 * `instanceBiomeLook` (a part with `instanceBiomeLook: true`).
 */
export function applyUnderstoryPalette(material, config, tileId = null, role = 'auto', {
  biomeLook = false,
  bounds = null,
  softEdges = false,
  volumeWeight = GROUND_PLANT_VOLUME_WEIGHT,
  normalWeight = 1,
  responseClass = 'broadleaf',
} = {}) {
  const sample = authoredFoliageColor(material);
  const graded = gradePlantPart(sample, resolveFoliagePalette(config, tileId), role);
  // Leaves follow the meadow/canopy patches; non-green stones, stems, and petals stay grounded.
  const plantGreen = (role === 'leaf' || role === 'foliage')
    ? float(1)
    : (role === 'auto' ? authoredGreenMask(sample) : float(0));
  const patched = meadowPatchOnPlant(graded, config);
  const local = (role === 'leaf' || role === 'foliage') ? patched : mix(graded, patched, plantGreen);
  const blossom = role === 'petal' || role === 'center';
  const cutoutAlpha = softEdges && material.map && !blossom ? authoredTexture(material.map).a : null;
  applyUnderstorySurface(material, {
    config, color: local, bounds, leaf: plantGreen, blossom, volumeWeight, normalWeight, cutoutAlpha,
    biomeGrade: biomeLook ? biomeUnderstoryColor : null, responseClass,
  });
  if (cutoutAlpha) {
    let opacity = cutoutAlpha;
    if (material.alphaMap) opacity = opacity.mul(authoredTexture(material.alphaMap).g);
    if (material.opacity < 1) opacity = opacity.mul(material.opacity);
    material.opacityNode = opacity;
  }
  if ('roughness' in material) {
    // Rain film on leaves that face the sky: the sun glints, as on the terrain.
    const wet = surfaceWetnessUniform.mul(smoothstep(0.1, 0.7, normalWorld.y));
    material.roughnessNode = mix(materialRoughness, materialRoughness.min(WET_LEAF_ROUGHNESS), wet);
  }
  return applyCloudShadow(material, config.sky);
}
