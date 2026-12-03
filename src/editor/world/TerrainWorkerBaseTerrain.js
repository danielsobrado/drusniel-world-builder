import { AZGAAR_MACRO_SOURCE_KIND } from '../import/AzgaarMacroWorldSource.js';

const AZGAAR_MACRO_SOURCE_VERSION = 2;

const TERRAIN_FIELD_NAMES = Object.freeze([
  'elevation',
  'biomeId',
  'mountainness',
  'ruggedness',
  'valleyness',
]);

const OPTIONAL_TERRAIN_WORKER_FIELDS = Object.freeze([
  'temperature',
  'moisture',
  'wetness',
  'snowPotential',
  'forestPotential',
  'agriculturalPotential',
]);

function cloneValue(value) {
  return value === undefined ? undefined : structuredClone(value);
}

function terrainFields(baseTerrain) {
  const sourceFields = baseTerrain.atlas?.fields;
  const result = {};
  for (const name of TERRAIN_FIELD_NAMES) {
    const payload = sourceFields?.[name];
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new Error(`Azgaar terrain worker source is missing field ${name}.`);
    }
    result[name] = structuredClone(payload);
  }
  for (const name of OPTIONAL_TERRAIN_WORKER_FIELDS) {
    const payload = sourceFields?.[name];
    if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
      result[name] = structuredClone(payload);
    }
  }
  return result;
}

/**
 * Terrain workers receive only the guidance required by chunk morphology and the
 * worker-side environmental field (climate potentials). Hydrology, population and
 * feature ids remain on the authoritative main-world source, keeping worker clones
 * and decoded resident memory bounded.
 */
export function createTerrainWorkerBaseTerrain(baseTerrain) {
  if (!baseTerrain) return null;
  if (baseTerrain.kind !== AZGAAR_MACRO_SOURCE_KIND
      || baseTerrain.version !== AZGAAR_MACRO_SOURCE_VERSION) {
    return structuredClone(baseTerrain);
  }

  return {
    kind: AZGAAR_MACRO_SOURCE_KIND,
    version: AZGAAR_MACRO_SOURCE_VERSION,
    profile: 'terrain-worker',
    source: cloneValue(baseTerrain.source),
    atlas: {
      width: baseTerrain.atlas?.width,
      height: baseTerrain.atlas?.height,
      fields: terrainFields(baseTerrain),
    },
    physical: cloneValue(baseTerrain.physical),
    bounds: cloneValue(baseTerrain.bounds),
    oceanTransitionCells: baseTerrain.oceanTransitionCells,
    terrain: cloneValue(baseTerrain.terrain),
    biomes: cloneValue(baseTerrain.biomes),
    rivers: cloneValue(baseTerrain.rivers ?? []),
    lakes: cloneValue(baseTerrain.lakes ?? []),
    routes: cloneValue(baseTerrain.routes ?? []),
    ...(baseTerrain.settlementArchitectureGrammar ? { settlementArchitectureGrammar: cloneValue(baseTerrain.settlementArchitectureGrammar) } : {}),
    ...(baseTerrain.settlements ? { settlements: cloneValue(baseTerrain.settlements) } : {}),
    ...(baseTerrain.settlementRegistry ? { settlementRegistry: cloneValue(baseTerrain.settlementRegistry) } : {}),
    ...(baseTerrain.regionalMorphology ? {
      regionalMorphology: cloneValue(baseTerrain.regionalMorphology),
      regionalMorphologyOptions: cloneValue(baseTerrain.regionalMorphologyOptions),
    } : {}),
  };
}

export const TERRAIN_WORKER_GUIDANCE_FIELDS = TERRAIN_FIELD_NAMES;
