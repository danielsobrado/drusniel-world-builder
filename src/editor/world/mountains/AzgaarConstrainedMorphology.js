import { AZGAAR_LAND_HEIGHT, convertAzgaarHeight, landReliefFraction } from '../AzgaarElevation.js';
import {
  blendMountainProfiles,
  classifyMountainProfileWeights,
} from './MountainProfiles.js';
import { bakeRegionalMorphology } from './RegionalMorphologyBaker.js';
import { buildMountainRidgeSkeleton } from './MountainRidgeSkeleton.js';
import { solveCanonicalRiverBeds } from './CanonicalRiverBeds.js';
import { buildCanonicalCatchmentField } from './CanonicalCatchmentField.js';

/**
 * Layer 1 (Canonical Azgaar Geography) -> Layer 2 (Deterministic Mountain Morphology).
 *
 * Enriches any imported Azgaar map within strict geographical constraints:
 *  - Preserves coastlines, lakes, and relative mountain locations.
 *  - Preserves 100% of imported settlements with buildable pads.
 *  - Preserves major Azgaar river courses with downhill drainage.
 *  - Preserves road/pass corridors with bounded gradients.
 *  - Keys every regional cache tile by map content hash, seed, scale config,
 *    morphology config, and generator version.
 */

export const MORPHOLOGY_GENERATOR_VERSION = 7;

const catchmentFields = new WeakMap();

const BASE_SMOOTHING_TEXELS = 3;
// The bake replaces the procedural ridge and alpine relief at full weight; 1.4x profile uplift
// matches its local relief (97 vs 100 m std, mean slope 0.50 vs 0.47 over Astalor's prepared region).
const BAKE_UPLIFT_SCALE = 1.4;
const TENT_WEIGHTS = [1, 2, 3, 2, 1];

/** 5 x 5 tent average of `sample` around (x, z), taps `step` metres apart. */
export function smoothTent(sample, x, z, step) {
  let sum = 0;
  for (let j = 0; j < 5; j += 1) {
    for (let i = 0; i < 5; i += 1) {
      sum += sample(x + (i - 2) * step, z + (j - 2) * step) * TENT_WEIGHTS[i] * TENT_WEIGHTS[j];
    }
  }
  return sum / 81;
}

function sharedCatchment(generator, config, sampleElevation, isWater) {
  if (!config || config.incisionGain === 0) return null;
  const key = JSON.stringify(config);
  const cached = catchmentFields.get(generator);
  if (cached?.key === key) return cached.field;
  const { bounds, atlas, physical } = generator.source;
  const metersPerCell = physical.widthMeters / bounds.widthCells;
  const field = buildCanonicalCatchmentField({
    minX: bounds.minCellX * metersPerCell,
    minZ: bounds.minCellZ * metersPerCell,
    maxX: (bounds.minCellX + bounds.widthCells) * metersPerCell,
    maxZ: (bounds.minCellZ + bounds.heightCells) * metersPerCell,
    atlasWidth: atlas.width,
    atlasHeight: atlas.height,
    sampleElevation, isWater, config,
  });
  catchmentFields.set(generator, { key, field });
  return field;
}

function fnv1aUpdate(hash, byte) {
  let h = hash ^ (byte & 0xff);
  return Math.imul(h, 0x01000193) >>> 0;
}

function fnv1aBytes(bytes, seed = 0x811c9dc5) {
  let h = seed >>> 0;
  for (let i = 0; i < bytes.length; i += 1) {
    h = fnv1aUpdate(h, bytes[i]);
  }
  return h;
}

/** Deterministic 32-bit FNV-1a hash of a Float32Array's exact binary contents. */
export function hashFloat32Field(array) {
  const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
  return fnv1aBytes(bytes).toString(16).padStart(8, '0');
}

/**
 * Deterministic cache key for regional mountain morphology.
 * Keyed by map content, world seed, scale config, morphology config, and
 * generator version — making the cache a pure optimization, never truth.
 */
export function serializeMorphologyCacheInputs({
  source,
  seed = 0,
  worldScale = null,
  mountainProfiles = null,
  generatorVersion = MORPHOLOGY_GENERATOR_VERSION,
  regionBounds = null,
  worldFingerprint = null,
  fluvialIterations = 6,
  thermalIterations = 8,
}) {
  return JSON.stringify({
    generatorVersion,
    seed,
    worldFingerprint,
    source: source && !worldFingerprint ? {
      kind: source.kind,
      version: source.version,
      source: source.source,
      atlas: source.atlas,
      physical: source.physical,
      bounds: source.bounds,
      terrain: source.terrain,
      terrainGuidance: source.terrainGuidance,
      biomes: source.biomes,
      rivers: source.rivers,
      lakes: source.lakes,
      routes: source.routes,
      settlements: source.settlements,
    } : null,
    worldScale,
    mountainProfiles,
    regionBounds,
    fluvialIterations,
    thermalIterations,
  }, (_key, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]]))
    : value);
}

/** Computes a canonical SHA-256 identity once before an offline multi-region bake. */
export async function computeMorphologyWorldFingerprint(input) {
  if (!globalThis.crypto?.subtle) throw new Error('SHA-256 requires Web Crypto.');
  const payload = serializeMorphologyCacheInputs({ ...input, regionBounds: null, worldFingerprint: null });
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function computeMorphologyCacheKey(input) {
  const generatorVersion = input.generatorVersion ?? MORPHOLOGY_GENERATOR_VERSION;
  const payload = serializeMorphologyCacheInputs(input);
  // Offline prepared worlds include a SHA-256 world identity and exact region bounds.
  if (input.worldFingerprint) {
    const { originX, originZ, sizeMeters, spacingMeters } = input.regionBounds;
    return `morph-v${generatorVersion}-${input.worldFingerprint}-${originX}:${originZ}:${sizeMeters}:${spacingMeters}:${input.fluvialIterations ?? 6}:${input.thermalIterations ?? 8}`;
  }

  // Two independent 32-bit accumulators retain full UTF-16 code units.
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < payload.length; i += 1) {
    const unit = payload.charCodeAt(i);
    a = Math.imul(a ^ unit, 0x01000193);
    b = Math.imul(b ^ unit, 0x85ebca6b);
  }
  const digest = [a, b].map((h) => (h >>> 0).toString(16).padStart(8, '0')).join('');
  return `morph-v${generatorVersion}-${digest}`;
}

function polylineIntersectsBounds(points, minX, minZ, maxX, maxZ) {
  for (let i = 0; i < points.length; i += 1) {
    const [x, z] = points[i];
    if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) return true;
    if (i === 0) continue;
    const [previousX, previousZ] = points[i - 1];
    // Conservative segment bounds: long crossing segments must not be discarded.
    if (Math.max(previousX, x) >= minX && Math.min(previousX, x) <= maxX
        && Math.max(previousZ, z) >= minZ && Math.min(previousZ, z) <= maxZ) return true;
  }
  return false;
}

/**
 * Extracts Layer 1 geographical constraints from an `AzgaarMacroWorldGenerator`
 * and bakes a deterministic Layer 2 regional morphology tile covering
 * `[originX, originX + sizeMeters] × [originZ, originZ + sizeMeters]`.
 */
export function bakeConstrainedAzgaarRegion({
  generator,
  profileCatalog,
  originX,
  originZ,
  sizeMeters = profileCatalog.regionDefaults?.regionSizeMeters ?? 16384,
  spacingMeters = profileCatalog.regionDefaults?.sampleSpacingMeters ?? 32,
  worldScale = null,
  generatorVersion = MORPHOLOGY_GENERATOR_VERSION,
  worldFingerprint = null,
  fluvialIterations = 6,
  thermalIterations = 8,
}) {
  const source = generator.source;
  const metersPerCell = source.physical.widthMeters / source.bounds.widthCells;
  const atlasToWorld = ([ax, ay]) => [
    (source.bounds.minCellX + (ax / source.atlas.width) * source.bounds.widthCells) * metersPerCell,
    (source.bounds.minCellZ + (ay / source.atlas.height) * source.bounds.heightCells) * metersPerCell,
  ];
  const worldToCell = (worldX, worldZ) => [worldX / metersPerCell, worldZ / metersPerCell];

  const sampleRawElevation = (worldX, worldZ) => {
    const [cx, cz] = worldToCell(worldX, worldZ);
    return convertAzgaarHeight(generator.sampleRawHeight(cx, cz), source.terrain);
  };
  // The elevation atlas is flat inside each Azgaar cell (2-3 km), so the modest
  // uplift below left terraced plateaus with cliff steps; a ~3 km tent turns them into slopes.
  const smoothingStep = BASE_SMOOTHING_TEXELS * (source.bounds.widthCells * metersPerCell) / source.atlas.width;
  const sampleBaseElevation = (worldX, worldZ) => smoothTent(sampleRawElevation, worldX, worldZ, smoothingStep);

  const guidance = generator.ensureGuidance();
  const lakeIds = new Set((source.lakes ?? []).map((lake) => lake.id));
  const isWater = (worldX, worldZ) => {
    const [cx, cz] = worldToCell(worldX, worldZ);
    if (!generator.isInside(cx, cz)) return true;
    return generator.sampleRawHeight(cx, cz) < AZGAAR_LAND_HEIGHT
      || lakeIds.has(guidance.sampleNearest('featureId', cx - 0.5, cz - 0.5));
  };

  // Uplift mask: strictly driven by Azgaar elevation and mountainness guidance
  // so lowlands/coasts stay flat and mountains stay where Azgaar placed them.
  const sampleUpliftMask = (worldX, worldZ) => {
    const [cx, cz] = worldToCell(worldX, worldZ);
    const raw = generator.sampleRawHeight(cx, cz);
    if (raw < AZGAAR_LAND_HEIGHT + 2) return 0;
    const relief = landReliefFraction(raw, source.terrain);
    const mountainness = guidance
      ? (guidance.sampleContinuous('mountainness', cx - 0.5, cz - 0.5) ?? relief)
      : relief;
    return Math.max(0, Math.min(1, relief * 0.65 + mountainness * 0.55 - 0.12));
  };

  // Determine blended geological profile from Azgaar climate/biome signals across the region.
  const weightAccum = {};
  const sampleCount = 5;
  for (let iz = 0; iz < sampleCount; iz += 1) {
    for (let ix = 0; ix < sampleCount; ix += 1) {
      const wx = originX + ((ix + 0.5) / sampleCount) * sizeMeters;
      const wz = originZ + ((iz + 0.5) / sampleCount) * sizeMeters;
      const [cx, cz] = worldToCell(wx, wz);
      const raw = generator.sampleRawHeight(cx, cz);
      if (!generator.isInside(cx, cz) || raw < AZGAAR_LAND_HEIGHT || isWater(wx, wz)) continue;
      const biomeId = guidance.sampleNearest('biomeId', cx - 0.5, cz - 0.5) ?? 4;
      const ruggedness = guidance.sampleContinuous('ruggedness', cx - 0.5, cz - 0.5) ?? 0.5;
      const temperatureC = guidance.sampleContinuous('temperature', cx - 0.5, cz - 0.5) ?? 5;
      const precipitation = guidance.sampleContinuous('precipitation', cx - 0.5, cz - 0.5) ?? 45;
      const w = classifyMountainProfileWeights({
        biomeId,
        temperatureC,
        precipitation,
        elevationFraction: landReliefFraction(raw, source.terrain),
        ruggedness,
      });
      for (const [k, v] of Object.entries(w)) {
        weightAccum[k] = (weightAccum[k] ?? 0) + v;
      }
    }
  }
  const profile = blendMountainProfiles(profileCatalog, weightAccum);
  // Azgaar base elevation carries the macro peak height; the uplift carries the local relief.
  const enrichmentProfile = {
    ...profile,
    upliftMeters: profile.upliftMeters * BAKE_UPLIFT_SCALE,
  };

  const margin = 1540;
  const minX = originX - margin;
  const minZ = originZ - margin;
  const maxX = originX + sizeMeters + margin;
  const maxZ = originZ + sizeMeters + margin;

  // River constraints from Azgaar polylines.
  const metersPerAtlasPx = source.physical.widthMeters / source.atlas.width;
  const globalRivers = solveCanonicalRiverBeds((source.rivers ?? []).map((river) => ({
    id: river.id,
    points: river.points.map(atlasToWorld),
    widthMeters: Math.max(40, Math.min(280, (river.widthAtlas ?? 0.25) * metersPerAtlasPx)),
  })), sampleBaseElevation);
  const rivers = globalRivers.filter((river) =>
    polylineIntersectsBounds(river.points, minX, minZ, maxX, maxZ));

  // Settlement buildable-pad constraints from Azgaar burgs.
  const settlements = [];
  for (const burg of source.settlements ?? []) {
    const wx = burg.cellX * metersPerCell;
    const wz = burg.cellZ * metersPerCell;
    if (wx < minX || wx > maxX || wz < minZ || wz > maxZ) continue;
    const radius = Math.max(180, Math.min(450, (burg.radiusCells ?? 90) * metersPerCell));
    settlements.push({
      id: burg.id,
      name: burg.name,
      x: wx,
      z: wz,
      radiusMeters: radius,
      blendMeters: radius * 1.5,
      elevation: sampleBaseElevation(wx, wz),
    });
  }

  // Road/pass corridors from Azgaar routes.
  const passes = [];
  for (const route of source.routes ?? []) {
    const worldPts = route.points.map(atlasToWorld);
    if (!polylineIntersectsBounds(worldPts, minX, minZ, maxX, maxZ)) continue;
    passes.push({
      points: worldPts,
      halfWidthMeters: route.group === 'roads' ? 140 : 80,
    });
  }

  const regionBounds = { originX, originZ, sizeMeters, spacingMeters };
  const cacheKey = computeMorphologyCacheKey({
    source,
    seed: generator.seed,
    worldScale,
    mountainProfiles: profileCatalog,
    generatorVersion,
    regionBounds,
    worldFingerprint,
    fluvialIterations,
    thermalIterations,
  });

  const ridgeSkeleton = profileCatalog.ridgeSkeleton && buildMountainRidgeSkeleton({
    minX: originX, minZ: originZ, maxX: originX + sizeMeters, maxZ: originZ + sizeMeters,
    config: profileCatalog.ridgeSkeleton,
    sample(worldX, worldZ) {
      if (isWater(worldX, worldZ)) return { land: false };
      const [cx, cz] = worldToCell(worldX, worldZ);
      return {
        land: true,
        elevation: sampleBaseElevation(worldX, worldZ),
        mountainness: guidance.sampleContinuous('mountainness', cx - 0.5, cz - 0.5)
          ?? landReliefFraction(generator.sampleRawHeight(cx, cz), source.terrain),
        valleyness: guidance.sampleContinuous('valleyness', cx - 0.5, cz - 0.5) ?? 0,
      };
    },
  });

  const catchment = sharedCatchment(generator, profileCatalog.catchment, sampleBaseElevation, isWater);
  const baked = bakeRegionalMorphology({
    originX,
    originZ,
    sizeMeters,
    spacingMeters,
    profile: enrichmentProfile,
    seed: generator.seed,
    sampleBaseElevation,
    sampleUpliftMask,
    sampleRidgeBoost: ridgeSkeleton?.sampleBoost,
    sampleCatchment: catchment?.sample,
    catchmentIncisionGain: profileCatalog.catchment?.incisionGain ?? 0,
    rivers,
    passes,
    settlements,
    isWater,
    fluvialIterations,
    thermalIterations,
  });

  return {
    ...baked,
    cacheKey,
    generatorVersion,
    constrainedSettlementCount: settlements.length,
    constrainedRiverCount: rivers.length,
    constrainedRouteCount: passes.length,
    ridgeNodeCount: ridgeSkeleton?.nodeCount ?? 0,
    ridgeLinkCount: ridgeSkeleton?.linkCount ?? 0,
  };
}
