import {
  CACHE_DOMAINS,
  CACHE_SCHEMA,
  createDerivedCacheKey,
  serializeCanonicalRecipe,
  sha256Hex,
} from './DerivedCacheKey.js';
import { fingerprintBaseTerrain } from './TerrainPageRecipe.js';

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
    sha256Hex(serializeCanonicalRecipe(placementSamplingConfig ?? null)),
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
