import {
  CACHE_DOMAINS,
  CACHE_SCHEMA,
  createDerivedCacheKey,
  serializeCanonicalRecipe,
  sha256Hex,
} from './DerivedCacheKey.js';
import { SETTLEMENT_PLAN_VERSION } from '../editor/world/settlements/SettlementPlanVersion.js';

function normalizeOverrides(entries) {
  if (!Array.isArray(entries) || entries.length === 0) return [];
  return entries
    .map((entry) => [entry[0], entry[1], entry[2]])
    .sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
}

/**
 * Computes a compact, stable fingerprint for a baseTerrain source object.
 * Results are cached per object identity in a WeakMap so large Azgaar atlases
 * are fingerprinted once per baseTerrain load rather than per chunk request.
 */
const baseTerrainFingerprintCache = new WeakMap();

async function fingerprintAtlasField(name, field) {
  let contentHash = null;
  if (typeof field?.data === 'string' && field.data.length > 0) {
    contentHash = await sha256Hex(field.data);
  } else if (ArrayBuffer.isView(field?.data)) {
    contentHash = await sha256Hex(
      new Uint8Array(field.data.buffer, field.data.byteOffset, field.data.byteLength),
    );
  } else if (field?.data instanceof ArrayBuffer) {
    contentHash = await sha256Hex(new Uint8Array(field.data));
  }
  return {
    name,
    encoding: field?.encoding ?? null,
    scale: field?.scale ?? null,
    offset: field?.offset ?? null,
    byteLength: field?.data?.byteLength ?? field?.data?.length ?? field?.length ?? 0,
    checksum: field?.checksum ?? null,
    contentHash,
  };
}

export async function fingerprintBaseTerrain(baseTerrain) {
  if (!baseTerrain) return 'procedural-default';
  const existing = baseTerrainFingerprintCache.get(baseTerrain);
  if (existing) return existing;

  const promise = (async () => {
    const atlasFields = baseTerrain.atlas?.fields
      ? await Promise.all(
        Object.keys(baseTerrain.atlas.fields)
          .sort()
          .map((name) => fingerprintAtlasField(name, baseTerrain.atlas.fields[name])),
      )
      : null;
    const summary = {
      kind: baseTerrain.kind ?? null,
      version: baseTerrain.version ?? null,
      source: baseTerrain.source ?? null,
      physical: baseTerrain.physical ?? null,
      bounds: baseTerrain.bounds ?? null,
      oceanTransitionCells: baseTerrain.oceanTransitionCells ?? null,
      terrain: baseTerrain.terrain ?? null,
      biomes: baseTerrain.biomes ?? null,
      atlasDims: baseTerrain.atlas
        ? { width: baseTerrain.atlas.width, height: baseTerrain.atlas.height }
        : null,
      atlasFields,
      riversHash: baseTerrain.rivers?.length
        ? await sha256Hex(serializeCanonicalRecipe(baseTerrain.rivers))
        : null,
      lakesHash: baseTerrain.lakes?.length
        ? await sha256Hex(serializeCanonicalRecipe(baseTerrain.lakes))
        : null,
      routesHash: baseTerrain.routes?.length
        ? await sha256Hex(serializeCanonicalRecipe(baseTerrain.routes))
        : null,
      settlementCount: baseTerrain.settlements?.length ?? 0,
      // Towns level the ground, pave it and keep plants off it, so their rules are part of it.
      settlementPlans: baseTerrain.settlements?.length ? SETTLEMENT_PLAN_VERSION : null,
      regionalMorphologyRevision: baseTerrain.regionalMorphology?.cacheKey
        ?? baseTerrain.regionalMorphology?.version
        ?? null,
    };
    return sha256Hex(serializeCanonicalRecipe(summary));
  })().catch((error) => {
    baseTerrainFingerprintCache.delete(baseTerrain);
    throw error;
  });

  baseTerrainFingerprintCache.set(baseTerrain, promise);
  return promise;
}

const configFingerprintCache = new WeakMap();

async function fingerprintConfigObject(config) {
  if (!config) return 'none';
  const existing = configFingerprintCache.get(config);
  if (existing) return existing;
  const promise = Promise.resolve()
    .then(() => sha256Hex(serializeCanonicalRecipe(config)))
    .catch((error) => {
      configFingerprintCache.delete(config);
      throw error;
    });
  configFingerprintCache.set(config, promise);
  return promise;
}

/**
 * Builds a deterministic recipe-addressed DDC key for a CPU-side terrain page.
 */
export async function createTerrainPageCacheKey({
  generatorMetadata,
  baseTerrain = null,
  chunkX,
  chunkZ,
  chunkSize,
  tileSize,
  surfaceMaskConfig = null,
  seaDiffractionConfig = null,
  vegetationScatterConfig = null,
  terrainOverrides = null,
  schema = CACHE_SCHEMA.TERRAIN_PAGE,
}) {
  const [
    baseTerrainHash,
    surfaceMaskHash,
    seaDiffractionHash,
    vegetationScatterHash,
  ] = await Promise.all([
    fingerprintBaseTerrain(baseTerrain),
    fingerprintConfigObject(surfaceMaskConfig),
    fingerprintConfigObject(seaDiffractionConfig),
    fingerprintConfigObject(vegetationScatterConfig),
  ]);

  const tileOverrides = normalizeOverrides(terrainOverrides?.tiles);
  const heightOverrides = normalizeOverrides(terrainOverrides?.heights);
  const localOverrideHash = tileOverrides.length === 0 && heightOverrides.length === 0
    ? 'clean'
    : await sha256Hex(serializeCanonicalRecipe({ tiles: tileOverrides, heights: heightOverrides }));

  return createDerivedCacheKey({
    domain: CACHE_DOMAINS.TERRAIN_PAGE,
    schema,
    generator: generatorMetadata,
    baseTerrainHash,
    chunkX,
    chunkZ,
    chunkSize,
    tileSize,
    surfaceMaskHash,
    seaDiffractionHash,
    vegetationScatterHash,
    localOverrideHash,
    format: 'terrain-page-bin-v1',
  });
}
