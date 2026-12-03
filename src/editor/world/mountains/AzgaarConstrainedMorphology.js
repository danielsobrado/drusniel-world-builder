import { AZGAAR_LAND_HEIGHT, convertAzgaarHeight, landReliefFraction } from '../AzgaarElevation.js';
import {
  blendMountainProfiles,
  classifyMountainProfileWeights,
} from './MountainProfiles.js';
import { bakeRegionalMorphology } from './RegionalMorphologyBaker.js';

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

export const MORPHOLOGY_GENERATOR_VERSION = 1;

function fnv1aUpdate(hash, byte) {
  let h = hash ^ (byte & 0xff);
  return Math.imul(h, 0x01000193) >>> 0;
}

function fnv1aString(str, seed = 0x811c9dc5) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h = fnv1aUpdate(h, str.charCodeAt(i));
  }
  return h;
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
export function computeMorphologyCacheKey({
  source,
  seed = 0,
  worldScale = null,
  mountainProfiles = null,
  generatorVersion = MORPHOLOGY_GENERATOR_VERSION,
  regionBounds = null,
}) {
  let h = 0x811c9dc5;
  h = fnv1aString(JSON.stringify({
    generatorVersion,
    seed,
    mapId: source?.source?.mapId ?? null,
    mapSeed: source?.source?.seed ?? null,
    atlas: source?.atlas ? [source.atlas.width, source.atlas.height] : null,
    physical: source?.physical
      ? [
        source.physical.widthMeters,
        source.physical.heightMeters,
        source.physical.geographicCompression ?? 1,
      ]
      : null,
    terrain: source?.terrain
      ? [
        source.terrain.elevationScale ?? null,
        source.terrain.heightExponent ?? null,
        source.terrain.verticalExaggeration ?? null,
      ]
      : null,
    worldScale,
    mountainProfiles,
    regionBounds,
  }), h);

  // Include encoded elevation & biome atlas payloads so any map content edit invalidates the cache.
  const elevData = source?.atlas?.fields?.elevation?.data ?? source?.atlas?.heightData?.data;
  const biomeData = source?.atlas?.fields?.biomeId?.data ?? source?.atlas?.biomeData?.data;
  if (typeof elevData === 'string') h = fnv1aString(elevData, h);
  if (typeof biomeData === 'string') h = fnv1aString(biomeData, h);

  return `morph-v${generatorVersion}-${h.toString(16).padStart(8, '0')}`;
}

function polylineIntersectsBounds(points, minX, minZ, maxX, maxZ) {
  for (let i = 0; i < points.length; i += 1) {
    const [x, z] = points[i];
    if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) return true;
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
  sizeMeters = 16384,
  spacingMeters = 32,
  worldScale = null,
  generatorVersion = MORPHOLOGY_GENERATOR_VERSION,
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

  const sampleBaseElevation = (worldX, worldZ) => {
    const [cx, cz] = worldToCell(worldX, worldZ);
    const raw = generator.sampleRawHeight(cx, cz);
    return convertAzgaarHeight(raw, source.terrain);
  };

  const isWater = (worldX, worldZ) => {
    const [cx, cz] = worldToCell(worldX, worldZ);
    if (!generator.isInside(cx, cz)) return true;
    return generator.sampleRawHeight(cx, cz) < AZGAAR_LAND_HEIGHT;
  };

  // Uplift mask: strictly driven by Azgaar elevation and mountainness guidance
  // so lowlands/coasts stay flat and mountains stay where Azgaar placed them.
  const guidance = generator.hasMorphologyGuidance ? generator.ensureGuidance() : null;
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
      if (raw < AZGAAR_LAND_HEIGHT) continue;
      const biomeId = generator.sampleBiome(Math.floor(cx), Math.floor(cz)) ?? 4;
      const ruggedness = guidance ? (guidance.sampleContinuous('ruggedness', cx, cz) ?? 0.5) : 0.5;
      const tempNorm = guidance ? (guidance.sampleContinuous('temperature', cx, cz) ?? 0.5) : 0.5;
      const precNorm = guidance ? (guidance.sampleContinuous('precipitation', cx, cz) ?? 0.5) : 0.5;
      const w = classifyMountainProfileWeights({
        biomeId,
        temperatureC: -40 + tempNorm * 60,
        precipitation: precNorm * 100,
        elevationFraction: landReliefFraction(raw, source.terrain),
        ruggedness,
      });
      for (const [k, v] of Object.entries(w)) {
        weightAccum[k] = (weightAccum[k] ?? 0) + v;
      }
    }
  }
  const profile = blendMountainProfiles(profileCatalog, weightAccum);
  // Scale uplift modestly because Azgaar base elevation already carries the macro peak height.
  const enrichmentProfile = {
    ...profile,
    upliftMeters: profile.upliftMeters * 0.35,
  };

  const margin = 1024;
  const minX = originX - margin;
  const minZ = originZ - margin;
  const maxX = originX + sizeMeters + margin;
  const maxZ = originZ + sizeMeters + margin;

  // River constraints from Azgaar polylines.
  const metersPerAtlasPx = source.physical.widthMeters / source.atlas.width;
  const rivers = [];
  for (const river of source.rivers ?? []) {
    const worldPts = river.points.map(atlasToWorld);
    if (!polylineIntersectsBounds(worldPts, minX, minZ, maxX, maxZ)) continue;
    rivers.push({
      points: worldPts,
      widthMeters: Math.max(40, Math.min(280, (river.widthAtlas ?? 0.25) * metersPerAtlasPx)),
    });
  }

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
  });

  const baked = bakeRegionalMorphology({
    originX,
    originZ,
    sizeMeters,
    spacingMeters,
    profile: enrichmentProfile,
    seed: generator.seed,
    sampleBaseElevation,
    sampleUpliftMask,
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
  };
}
