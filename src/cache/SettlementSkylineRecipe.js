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
  return [...entries].sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
}

function canonicalizeSettlementDescriptor(settlement) {
  if (!settlement || typeof settlement !== 'object') return null;
  return {
    id: settlement.id,
    name: settlement.name ?? '',
    cellX: settlement.cellX,
    cellZ: settlement.cellZ,
    population: settlement.population ?? 0,
    capital: Boolean(settlement.capital),
    port: Boolean(settlement.port),
    citadel: Boolean(settlement.citadel),
    plaza: Boolean(settlement.plaza),
    walls: Boolean(settlement.walls),
    shanty: Boolean(settlement.shanty),
    temple: Boolean(settlement.temple),
    culture: settlement.culture ?? null,
    state: settlement.state ?? null,
    type: settlement.type ?? null,
    feature: settlement.feature ?? null,
  };
}

/**
 * Builds a deterministic SHA-256 recipe-addressed DDC key for a settlement's
 * derived plan and 96 m district skyline HLOD buffers (`drusniel.settlement`).
 */
export async function createSettlementSkylineCacheKey({
  generatorMetadata = null,
  baseTerrain = null,
  settlement,
  reachCells = 0,
  districtCellMetres = 96,
  districtMinBuildings = 96,
  planVersion = 1,
  architectureGrammarHash = null,
  terrainOverrides = null,
  schema = CACHE_SCHEMA.SETTLEMENT,
}) {
  const [baseTerrainHash, overridesHash] = await Promise.all([
    fingerprintBaseTerrain(baseTerrain),
    terrainOverrides
      ? sha256Hex(serializeCanonicalRecipe({
        tiles: canonicalizeOverrides(terrainOverrides.tiles),
        heights: canonicalizeOverrides(terrainOverrides.heights),
      }))
      : Promise.resolve('none'),
  ]);

  return createDerivedCacheKey({
    domain: CACHE_DOMAINS.SETTLEMENT,
    schema,
    generator: generatorMetadata,
    baseTerrainHash,
    settlement: canonicalizeSettlementDescriptor(settlement),
    reachCells: Math.ceil(reachCells || 0),
    districtLod: {
      cellMetres: districtCellMetres,
      minBuildings: districtMinBuildings,
    },
    planVersion,
    architectureGrammarHash,
    overridesHash,
    format: 'settlement-skyline-bin-v1',
  });
}
