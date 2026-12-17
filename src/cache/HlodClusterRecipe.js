import {
  CACHE_DOMAINS,
  CACHE_SCHEMA,
  createDerivedCacheKey,
  serializeCanonicalRecipe,
  sha256Hex,
} from './DerivedCacheKey.js';
import { fingerprintBaseTerrain } from './TerrainPageRecipe.js';

const VALID_CLUSTER_KINDS = new Set(['construction', 'geology', 'canopy', 'regional']);

function canonicalizeOverrides(entries) {
  if (!Array.isArray(entries) || entries.length <= 1) return entries ?? [];
  return [...entries].sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
}

/**
 * Deterministic SHA-256 recipe-addressed DDC key for `CACHE_DOMAINS.HLOD_CLUSTER`
 * (`drusniel.hlod-cluster`), covering:
 *  - `construction`: semantic compound construction / workshop massing shells
 *  - `geology`: 2x2 cell (`256 m`) simplified rock outcrop cluster hulls
 *  - `canopy`: 4x4 cell (`512 m`) connected forest canopy stand lobe tables
 */
export async function createHlodClusterCacheKey({
  kind,
  clusterId,
  generatorMetadata = null,
  baseTerrain = null,
  semanticInput = null,
  configInput = null,
  terrainOverrides = null,
  schema = CACHE_SCHEMA.HLOD_CLUSTER,
}) {
  if (!VALID_CLUSTER_KINDS.has(kind)) {
    throw new Error(`Invalid HLOD cluster kind "${kind}".`);
  }
  if (typeof clusterId !== 'string' || clusterId.length === 0) {
    throw new Error('HLOD cluster recipe requires a non-empty string clusterId.');
  }

  const [baseTerrainHash, semanticHash, configHash, overridesHash] = await Promise.all([
    baseTerrain ? fingerprintBaseTerrain(baseTerrain) : Promise.resolve('none'),
    semanticInput ? sha256Hex(serializeCanonicalRecipe(semanticInput)) : Promise.resolve('none'),
    configInput ? sha256Hex(serializeCanonicalRecipe(configInput)) : Promise.resolve('none'),
    terrainOverrides
      ? sha256Hex(serializeCanonicalRecipe({
        tiles: canonicalizeOverrides(terrainOverrides.tiles),
        heights: canonicalizeOverrides(terrainOverrides.heights),
      }))
      : Promise.resolve('none'),
  ]);

  return createDerivedCacheKey({
    domain: CACHE_DOMAINS.HLOD_CLUSTER,
    schema,
    kind,
    clusterId,
    generator: generatorMetadata,
    baseTerrainHash,
    semanticHash,
    configHash,
    overridesHash,
    format: 'hlod-cluster-bin-v1',
  });
}
