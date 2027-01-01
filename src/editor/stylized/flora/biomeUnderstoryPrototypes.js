import * as THREE from 'three/webgpu';
import {
  attribute,
  cameraViewMatrix,
  clamp,
  color,
  dot,
  float,
  mix,
  normalGeometry,
  normalViewGeometry,
  normalWorld,
  positionGeometry,
  positionWorld,
  smoothstep,
  texture,
  uv,
  vec3,
  vec4,
} from 'three/tsl';
import { LOOK_SNOW_STEPS } from '../../biomes/BiomeLooks.js';
import { surfaceWetnessUniform } from '../../weather/surfaceWetness.js';
import { applyPlantMotion } from '../PlantMotionNodes.js';
import { biomeUnderstoryColor } from '../AuthoredFoliageMaterial.js';
import { applyCloudShadow } from '../CloudShadow.js';
import { environmentSurface } from '../../environment/EnvironmentLookNodes.js';
import { perturbByHeight } from '../../../render/materials/surfaceLayers/PbrCoatBlend.js';
import { barkPackedNormal } from '../forest/TreeBarkMaterial.js';
import { acquireDeadwoodNoise } from '../forest/deadwoodNoise.js';
import { authoredGreenMask, gradePlantPart, resolveFoliagePalette } from '../forest/foliagePalette.js';
import { growthTint, lightUnderstory, understoryFootShade, understorySettings } from '../forest/UnderstorySurface.js';
import { foliageMaterialClass } from '../forest/FoliageNodeMaterial.js';
import { assignBushFoliageMaterialData } from '../../../render/postprocessing/PostProcessingMaterialData.js';
import { createProceduralBarkTextures } from '../forest/ProceduralBarkTextures.js';
import { deadwoodMaterial } from '../forest/forestDebrisPrototypes.js';
import { acquireIceTextures } from '../ice/iceTextures.js';
import { meadowPatchOnPlant } from '../understoryPatch.js';
import { worldNoiseField } from '../worldNoise.js';
import { WORLD_NOISE_LAYERS } from '../worldNoiseLayout.js';
import { applyUnderstoryCharacter, plantCollarScale } from '../surfaceCharacter/understoryCharacter.js';
import { sampleWorldSurfaceContextVarying } from '../worldSurfaceContext/WorldSurfaceContextState.js';
import { applyWorldSurfaceContact } from '../worldSurfaceContext/WorldSurfaceContactNodes.js';
import { COLD_ALPINE_BIOME_FLORA } from './biomeFloraColdAlpine.js';
import { COASTAL_ARID_BIOME_FLORA } from './biomeFloraCoastalArid.js';
import { MEADOW_FLOWERS } from './meadowFlowers.js';
import { SAVANNA_BADLANDS_BIOME_FLORA } from './biomeFloraSavannaBadlands.js';
import { TEMPERATE_ROAD_FARM_BIOME_FLORA } from './biomeFloraTemperateRoadFarm.js';
import { TROPICAL_BIOME_FLORA } from './biomeFloraTropical.js';
import { WETLAND_RAINFOREST_BIOME_FLORA } from './biomeFloraWetlandRainforest.js';
import { applyFoliageReactiveResponse } from '../forest/foliageReactive.js';

export const BIOME_FLORA_CATALOG = Object.freeze([
  ...COASTAL_ARID_BIOME_FLORA,
  ...SAVANNA_BADLANDS_BIOME_FLORA,
  ...TEMPERATE_ROAD_FARM_BIOME_FLORA,
  ...TROPICAL_BIOME_FLORA,
  ...WETLAND_RAINFOREST_BIOME_FLORA,
  ...COLD_ALPINE_BIOME_FLORA,
  ...MEADOW_FLOWERS,
]);

/** The plants a world draws. Meadow flowers stand only in `meadowFlowerBiomes`, where that is given. */
function floraOf({ meadowFlowerBiomes }) {
  if (!meadowFlowerBiomes) return BIOME_FLORA_CATALOG;
  return BIOME_FLORA_CATALOG.map(entry => (MEADOW_FLOWERS.includes(entry)
    ? { ...entry, tileIds: entry.tileIds.filter(tile => meadowFlowerBiomes.includes(tile)) } : entry)).filter(({ tileIds }) => tileIds.length);
}

function triplanarSample(map, point, weights) {
  const planes = [point.yz, point.zx, point.xy];
  const taps = planes.map((coord) => texture(map, coord));
  return {
    planes,
    taps,
    value: taps[0].mul(weights.x).add(taps[1].mul(weights.y)).add(taps[2].mul(weights.z)),
  };
}

function createLivingPlantMaterial(entry, config, environment = {}, deadwoodNoise = null) {
  const height = entry.height ?? 0.5;
  const settings = understorySettings(config);
  const material = new (foliageMaterialClass(THREE.MeshStandardNodeMaterial))({
    roughness: 0.78, metalness: 0, side: THREE.DoubleSide,
  });
  applyPlantMotion(material, {
    wind: config?.wind, height, profile: entry.motionProfile ?? 'woody-shrub', groundConform: true,
  });
  const sample = attribute('color', 'vec3');
  const palette = resolveFoliagePalette(config, entry.paletteTileId);
  const blossom = entry.kind === 'blossom';
  const base = gradePlantPart(sample, palette, 'auto');
  const plantGreen = authoredGreenMask(sample);
  const graded = blossom
    ? mix(base, gradePlantPart(sample, palette, 'petal'), smoothstep(0.15, 0.42, sample.r.max(sample.b)).mul(plantGreen.oneMinus()))
    : base;
  const patched = meadowPatchOnPlant(graded, config);
  const growth = growthTint(positionGeometry.y.div(height), float(1), plantGreen, settings.newGrowth);
  const pigment = mix(graded, patched, plantGreen).mul(growth);
  const local = biomeUnderstoryColor(blossom ? pigment : applyUnderstoryCharacter(material, {
    color: pigment, leaf: plantGreen, height: positionGeometry.y.div(height).clamp(0, 1),
  }));

  // Sample packed CC0 noise textures (deadwood-noise + world-noise micro) for real PBR surface detail.
  const uvCoord = uv();
  const grainSample = deadwoodNoise
    ? texture(deadwoodNoise.texture, uvCoord.mul(3.5))
    : worldNoiseField(WORLD_NOISE_LAYERS.micro)(positionGeometry.xz.mul(2.4));
  const microField = worldNoiseField(WORLD_NOISE_LAYERS.micro)(positionGeometry.xz.mul(3.8).add(positionGeometry.y.mul(1.6)));
  const veinRib = dot(uvCoord.sub(0.5).abs(), vec3(2, 0, 0).xy).oneMinus().clamp(0, 1);

  // Normal relief from vein height + organic noise texture before WSC contact blending.
  const reliefHeight = mix(grainSample.r, veinRib, plantGreen.mul(0.45)).mul(0.01);
  const bumpNormal = perturbByHeight(material.normalNode ?? normalViewGeometry, reliefHeight, 0.32);

  // Spatially varying PBR roughness: soft matte-waxy leaves, matte soil/woody base.
  const baseRoughness = blossom
    ? mix(float(0.66), float(0.78), grainSample.g)
    : mix(float(0.86), mix(float(0.56), float(0.74), microField.r), plantGreen);

  // Generic WSC contact collar + orthogonal foot AO (PR 4) so roots & cushions
  // track sloped terrain, resolved albedo, roughness, and slope normals seamlessly.
  const groundContact = sampleWorldSurfaceContextVarying(positionWorld.xz, 'biomeFlora');
  const contact = applyWorldSurfaceContact({
    surface: { color: local, roughness: baseRoughness, normal: bumpNormal },
    wsc: groundContact,
    profile: 'understory',
    fallbackHeight: positionGeometry.y,
    fallbackAlbedo: color(environment.soilColor ?? '#5c4a30').mul(mix(0.84, 1.12, grainSample.r)),
    noiseOffset: microField.g.sub(0.5),
    applyAo: false,
    heightScale: plantCollarScale(),
  });
  const baseRamp = smoothstep(0.0, Math.min(0.24, height * 0.30), contact.heightAbove);
  const contactAO = understoryFootShade(baseRamp, groundContact);
  const groundedColor = contact.color.mul(contactAO);

  const groundUpView = cameraViewMatrix.mul(vec4(groundContact.normal, 0)).xyz.normalize();
  const dryRoughness = contact.roughness.clamp(0.48, 1);
  material.normalNode = mix(contact.normal, groundUpView, plantGreen.mul(0.36)).normalize();
  material.roughnessNode = mix(dryRoughness, dryRoughness.min(0.28), surfaceWetnessUniform.mul(0.6));
  material.colorNode = environmentSurface('understory', groundedColor).color;
  lightUnderstory(material, {
    color: groundedColor, leaf: plantGreen, blossom, baseRamp, ground: groundContact,
    contact, height: contact.heightAbove, settings,
  });
  applyCloudShadow(material, config.sky);
  return applyFoliageReactiveResponse(assignBushFoliageMaterialData(material), 'bush');
}

/**
 * Glacial flora PBR material sharing `ice-detail.png` and `ice-normal-rough.png` via
 * triplanar projection, clearcoat, frost sparkle, and snow-skirt base blending.
 */
function createGlacialIceFloraMaterial(baseUrl = '') {
  const { detail, surface } = acquireIceTextures(baseUrl);
  const facing = normalGeometry.abs().pow(4);
  const weights = facing.div(dot(facing, vec3(1)).max(1e-4)).toVar();
  const fine = positionGeometry.mul(3.4).toVar();
  const coarse = positionGeometry.mul(1.1).toVar();

  const masks = triplanarSample(detail, coarse, weights).value.toVar();
  const fineSurface = triplanarSample(surface, fine, weights);
  const coarseSurface = triplanarSample(surface, coarse, weights);

  const w = [weights.x, weights.y, weights.z];
  const packedNormal = fineSurface.taps.map((tap, i) => barkPackedNormal(tap, fineSurface.planes[i]))
    .reduce((sum, n, i) => sum.add(n.mul(w[i])), vec3(0))
    .mul(0.55)
    .add(
      coarseSurface.taps.map((tap, i) => barkPackedNormal(tap, coarseSurface.planes[i]))
        .reduce((sum, n, i) => sum.add(n.mul(w[i])), vec3(0))
        .mul(0.45),
    )
    .normalize();

  const groundTouch = smoothstep(0.16, -0.05, positionGeometry.y.add(masks.g.sub(0.5).mul(0.08)));
  const groundUpView = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz.normalize();
  const iceNormal = mix(packedNormal, groundUpView, groundTouch.mul(0.75)).normalize();

  const look = attribute('instanceBiomeLook', 'vec4');
  const snowSteps = look.w.div(4).floor();
  const snowDepth = snowSteps.div(LOOK_SNOW_STEPS);
  const slopeSnow = smoothstep(0.42, 0.78, normalWorld.y.add(masks.g.sub(0.4).mul(0.45)))
    .mul(snowDepth.mul(1.15).clamp(0, 1));
  const basalSnow = groundTouch.mul(0.88);
  const cap = clamp(slopeSnow.max(basalSnow), 0, 1);

  const blueShare = clamp(smoothstep(0.28, 0.74, masks.b.mul(0.9).add(masks.r.mul(0.45)))
    .add(normalWorld.y.abs().oneMinus().mul(0.28)), 0, 1).toVar();
  const iceTint = mix(attribute('color', 'vec3'), color('#1f78c4'), blueShare.mul(0.42));
  const shadedIce = mix(iceTint, color('#edf4f9'), cap);
  const iceAlbedo = biomeUnderstoryColor(shadedIce);
  const mirrorRoughness = mix(mix(fineSurface.value.b.max(0.22), float(0.08), blueShare), float(0.82), cap);

  const material = new THREE.MeshPhysicalNodeMaterial({
    vertexColors: false,
    roughness: 0.16,
    metalness: 0,
    ior: 1.31,
    side: THREE.FrontSide,
    colorNode: iceAlbedo,
    normalNode: iceNormal,
    roughnessNode: mirrorRoughness,
    clearcoatNode: blueShare.mul(cap.oneMinus()).mul(0.85),
    clearcoatRoughnessNode: float(0.06),
    emissiveNode: iceAlbedo.mul(blueShare.mul(0.18).add(0.06)).mul(cap.oneMinus()),
  });
  return material;
}

/**
 * Time-sliced builder for all 80 biome-specific trunks, understories, small plants,
 * and glacier formations so boot and post-boot frames never stall in one burst.
 */
export function createBiomeUnderstoryPrototypeStepper(config = {}, environment = {}) {
  const baseUrl = environment.baseUrl ?? '';
  const deadwoodNoise = acquireDeadwoodNoise(baseUrl);
  const barkByProfile = new Map();
  const getBarkTextures = (profile = 'spruce') => {
    if (!barkByProfile.has(profile)) {
      barkByProfile.set(profile, createProceduralBarkTextures({ profile, resolution: 256 }));
    }
    return barkByProfile.get(profile);
  };
  const catalog = floraOf(config);
  let index = 0;

  function buildEntry(entry) {
    const geometry = entry.createGeometry();
    let material;
    let swapScannedBark = null;
    const isTrunk = entry.kind === 'trunk';

    if (entry.ice) {
      material = createGlacialIceFloraMaterial(baseUrl);
    } else if (isTrunk) {
      const deadwood = deadwoodMaterial(getBarkTextures(entry.barkProfile ?? 'spruce'), {
        ...environment,
        barkProfile: entry.barkProfile ?? 'spruce',
        horizontal: false,
        olderWood: true,
        roughness: 0.94,
        bumpScale: 0.024,
      });
      material = deadwood.material;
      swapScannedBark = deadwood.swapScannedBark;
    } else {
      material = createLivingPlantMaterial(entry, config, environment, deadwoodNoise);
    }

    return {
      id: `biome-flora/${entry.id}`,
      tileIds: entry.tileIds,
      paletteTileId: entry.paletteTileId,
      weight: entry.weight ?? 1.2,
      conform: entry.conform === true,
      rooted: isTrunk && entry.conform !== true,
      heightOffset: -0.015,
      parts: [{
        geometry,
        material,
        kind: isTrunk ? 'detail' : 'leaf',
        instanceBiomeLook: true,
      }],
      syncScannedBark(barkScans) {
        if (!swapScannedBark || !(barkScans instanceof Map)) return false;
        const scan = barkScans.get(entry.barkProfile ?? 'spruce');
        return scan ? swapScannedBark(scan) : false;
      },
    };
  }

  return {
    get remaining() { return catalog.length - index; },
    step(budgetMs = 4) {
      const batch = [];
      const started = Number.isFinite(budgetMs) ? performance.now() : 0;
      while (index < catalog.length) {
        batch.push(buildEntry(catalog[index++]));
        if (Number.isFinite(budgetMs) && performance.now() - started >= budgetMs) break;
      }
      return batch;
    },
  };
}

/**
 * Builds `StylizedGroundDetailView` prototype definitions for all 80 biome-specific
 * trunks, understories, small plants, and glacier formations across biomes `0–14` and `32`,
 * wired with PBR normal/roughness maps and smooth terrain contact skirts.
 */
export function createBiomeUnderstoryPrototypes(config = {}, environment = {}) {
  return createBiomeUnderstoryPrototypeStepper(config, environment).step(Infinity);
}
