import {
  CACHE_DOMAINS,
  CACHE_SCHEMA,
  createDerivedCacheKey,
  serializeCanonicalRecipe,
  sha256Hex,
} from './DerivedCacheKey.js';
import { fingerprintBaseTerrain } from './TerrainPageRecipe.js';

function canonicalizeOverrides(entries) {
  if (!Array.isArray(entries) || entries.length <= 1) return entries ?? [];
  return [...entries].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

function canonicalizeSamplingConfig(config) {
  if (!config || typeof config !== 'object') return null;
  return {
    ...config,
    tileOverrides: canonicalizeOverrides(config.tileOverrides),
    heightOverrides: canonicalizeOverrides(config.heightOverrides),
  };
}

/**
 * Builds a deterministic recipe-addressed DDC key for a PreparedPlacementChunk
 * (canonical vegetation/forest/rock placement distributions & distance fields).
 */
export async function createPlacementChunkCacheKey({
  generatorMetadata,
  baseTerrain = null,
  chunkX,
  chunkZ,
  chunkSize,
  placementSamplingConfig,
  schema = CACHE_SCHEMA.VEGETATION,
}) {
  const [baseTerrainHash, samplingConfigHash] = await Promise.all([
    fingerprintBaseTerrain(baseTerrain),
    sha256Hex(serializeCanonicalRecipe(canonicalizeSamplingConfig(placementSamplingConfig))),
  ]);

  return createDerivedCacheKey({
    domain: CACHE_DOMAINS.VEGETATION,
    schema,
    generator: generatorMetadata,
    baseTerrainHash,
    chunkX,
    chunkZ,
    chunkSize,
    samplingConfigHash,
    format: 'placement-chunk-bin-v1',
  });
}
