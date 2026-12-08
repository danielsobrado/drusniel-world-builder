import { PRIORITY_TIER } from '../../world-partition/CellPriority.js';
import { partitionCellKey } from '../../world-partition/CellRecord.js';
import { withinPreparationWindow } from '../world/PlacementPreparationWindow.js';

/** Null means the legacy predictor remains responsible for preparation. */
export function partitionVegetationCandidates(terrainView) {
  const partition = terrainView?.worldPartition;
  const focus = terrainView?.focusChunk;
  const desired = partition?.lastDesired;
  if (!partition?.config.enabled || !focus || !desired) return null;
  if (desired.byKey.get(partitionCellKey(focus.chunkX, focus.chunkZ))?.tier !== PRIORITY_TIER.CRITICAL) return null;
  if (partition.hidden || partition.lastBudgetStatus?.pauseSpeculativeWorkers) return [];
  const limit = partition.config.prediction.maxCorridorSteps;
  return desired.candidates.filter(candidate =>
    candidate.tier === PRIORITY_TIER.PREDICTED || candidate.tier === PRIORITY_TIER.VISIBLE,
  ).slice(0, limit);
}

/** Give speculative placement a spare worker slot, never a separate work queue. */
export function prefetchPartitionPlacement(terrainView, prepared, shouldYield) {
  if (!prepared?.window || prepared.disposed || shouldYield?.()) return false;
  const candidates = partitionVegetationCandidates(terrainView);
  if (!candidates?.length) return false;
  const concurrency = terrainView.worldPartition.config.scheduler.workerConcurrency;
  if (prepared.pending.size >= Math.max(0, concurrency - 1)) return false;
  for (const { cx, cz, tier } of candidates) {
    if (!withinPreparationWindow(cx, cz, prepared.window)
      || prepared.pending.has(partitionCellKey(cx, cz)) || prepared.get(cx, cz)) continue;
    prepared.request(cx, cz, tier);
    return true;
  }
  return false;
}
