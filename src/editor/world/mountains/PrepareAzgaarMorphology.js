import { AzgaarMacroWorldGenerator } from '../AzgaarMacroWorldGenerator.js';
import { serializeSettlementRegistry } from '../settlements/SettlementRegistry.js';
import { bakeConstrainedAzgaarRegion, computeMorphologyCacheKey, computeMorphologyWorldFingerprint } from './AzgaarConstrainedMorphology.js';
import { encodeRegionalMorphologyTile } from './RegionalMorphologyCodec.js';

/** Prepare selected globally aligned regions before a new world is ever played. */
export async function prepareAzgaarMorphology(document, {
  profileCatalog, worldScale, regionIndices, cache = null, onRegion = () => {},
}) {
  const source = document.world?.baseTerrain;
  const metadata = document.world?.generator;
  if (!source?.physical || !source.bounds || !Number.isSafeInteger(metadata?.seed)) {
    throw new Error('Morphology preparation requires a valid imported Azgaar world.');
  }
  if (source.regionalMorphology?.length || document.chunks?.length || document.objects?.length
      || document.voxelStamps?.length || document.forestEdits?.felled?.length
      || document.forestEdits?.planted?.length || document.forestEdits?.patches?.length) {
    throw new Error('Morphology preparation requires a fresh world; existing edits must not be migrated implicitly.');
  }
  const defaults = profileCatalog.regionDefaults;
  const size = defaults.regionSizeMeters;
  const spacing = defaults.sampleSpacingMeters;
  const halo = defaults.boundaryOverlapSamples * spacing;
  const limit = defaults.maxPreparedRegions;
  if (!Array.isArray(regionIndices) || !regionIndices.length || regionIndices.length > limit) {
    throw new Error(`Select between 1 and ${limit} morphology regions.`);
  }
  const unique = new Map();
  for (const [x, z] of regionIndices) {
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(z)
        || !Number.isSafeInteger(x * size) || !Number.isSafeInteger(z * size)) {
      throw new Error('Morphology region indices must be safe integers.');
    }
    unique.set(`${x}:${z}`, [x, z]);
  }
  const regions = [...unique.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const metersPerCell = source.physical.widthMeters / source.bounds.widthCells;
  const minX = source.bounds.minCellX * metersPerCell;
  const minZ = source.bounds.minCellZ * metersPerCell;
  const maxX = minX + source.bounds.widthCells * metersPerCell;
  const maxZ = minZ + source.bounds.heightCells * metersPerCell;
  const fingerprint = await computeMorphologyWorldFingerprint({
    source, seed: metadata.seed, worldScale, mountainProfiles: profileCatalog,
  });
  const generator = new AzgaarMacroWorldGenerator(source, metadata);
  const tiles = [];
  for (const [x, z] of regions) {
    if (x * size >= maxX || (x + 1) * size <= minX
        || z * size >= maxZ || (z + 1) * size <= minZ) {
      throw new Error(`Morphology region ${x},${z} is outside the imported map.`);
    }
    const regionBounds = {
      originX: x * size - halo, originZ: z * size - halo,
      sizeMeters: size + 2 * halo, spacingMeters: spacing,
    };
    const cacheKey = computeMorphologyCacheKey({ source, seed: metadata.seed,
      worldScale, mountainProfiles: profileCatalog, worldFingerprint: fingerprint, regionBounds });
    let tile = await cache?.read(cacheKey);
    const cacheHit = Boolean(tile);
    if (!tile) {
      const baked = bakeConstrainedAzgaarRegion({
        generator, profileCatalog, worldScale, worldFingerprint: fingerprint, ...regionBounds,
      });
      tile = encodeRegionalMorphologyTile(baked);
      await cache?.write(tile);
    }
    tiles.push(tile);
    onRegion({ x, z, completed: tiles.length, total: regions.length, cacheKey, cacheHit });
  }
  const preparedSource = {
    ...source,
    regionalMorphology: tiles,
    regionalMorphologyOptions: {
      edgeBlendMeters: 2 * halo, decodedRegionLimit: defaults.decodedRegionLimit, blendMode: 'separable-v1',
    },
  };
  delete preparedSource.settlementRegistry;
  if (preparedSource.settlements?.length) {
    const preparedGenerator = new AzgaarMacroWorldGenerator(preparedSource, metadata);
    preparedSource.settlementRegistry = serializeSettlementRegistry(
      preparedGenerator.ensureSettlementField(), preparedGenerator.settlementRegistryKey,
    );
  }
  return {
    ...document,
    world: { ...document.world, baseTerrain: preparedSource },
  };
}
