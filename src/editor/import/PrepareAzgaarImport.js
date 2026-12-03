import { importAzgaarFullJson } from './AzgaarJsonImporter.js';
import { decodeGuidanceField } from './AzgaarMacroWorldSource.js';
import { prepareAzgaarMorphology } from '../world/mountains/PrepareAzgaarMorphology.js';
import { selectMountainRegions } from '../world/mountains/SelectMountainRegions.js';
import { PreparedMorphologyCache } from '../world/mountains/PreparedMorphologyCache.js';
import { IndexedDbMorphologyStore } from '../world/mountains/IndexedDbMorphologyStore.js';

export function wantsMountainPreparation(config, options = {}) {
  return options.prepareMountainMorphology ?? config.import?.mountainProfiles?.regionDefaults?.prepareOnImport ?? false;
}

/** Called in the import worker before exposing the new world to gameplay. */
export async function prepareAzgaarImport(document, config, options = {}) {
  const world = importAzgaarFullJson(document, config, options);
  if (!wantsMountainPreparation(config, options)) return world;
  const profileCatalog = config.import?.mountainProfiles;
  if (!profileCatalog?.regionDefaults) throw new Error('Mountain profile configuration is required.');
  const source = world.world.baseTerrain;
  const regionIndices = options.morphologyRegionIndices
    ?? selectMountainRegions(source, decodeGuidanceField(source, 'elevation'), profileCatalog.regionDefaults);
  if (!Array.isArray(regionIndices)) throw new Error('Invalid morphology region selection.');
  if (!regionIndices.length) return world;
  const cache = new PreparedMorphologyCache(new IndexedDbMorphologyStore({
    maxEntries: profileCatalog.regionDefaults.persistentCacheRegions,
  }));
  try {
    const prepared = await prepareAzgaarMorphology(world, {
      profileCatalog, worldScale: config.worldScale, regionIndices, cache,
    });
    const count = prepared.world.baseTerrain.regionalMorphology.length;
    return { ...prepared, importWarnings: [...(prepared.importWarnings ?? []),
      `Prepared ${count} mountain regions before publication; terrain outside these regions uses the original generator.`] };
  } finally {
    cache.dispose();
  }
}
