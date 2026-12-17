import { scatterCellPublication, treeCellPublication } from '../../../world-partition/providers/VegetationCellPublication.js';

export function committedDetail(record) {
  if (!record?.published || !record.current || record.capacityUncertain) return false;
  if (record.placements === 0) return true;
  const evidence = record.sharedDrawEvidence;
  return record.bands.some(band => band !== 'culled') && evidence?.draws > 0
    && !evidence.missingGroups && evidence.materialsPrepared !== false
    && evidence.instanceBuffersSubmitted !== false;
}

export function clusterPublished(surface, trees, x, z, size) {
  if (!surface) return false;
  for (let dz = 0; dz < size; dz++) {
    for (let dx = 0; dx < size; dx++) {
      const cx = x * size + dx, cz = z * size + dz;
      const cell = { cx, cz, key: `${cx}:${cz}` };
      const record = trees
        ? treeCellPublication(surface.treeView, cell, surface.rockView)
        : scatterCellPublication(surface.rockView, cell);
      if (!committedDetail(record)) return false;
    }
  }
  return true;
}
