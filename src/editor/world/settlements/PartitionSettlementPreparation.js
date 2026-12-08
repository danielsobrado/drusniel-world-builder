import { PRIORITY_TIER, predictSourcePosition } from '../../../world-partition/CellPriority.js';
import { partitionCellKey, worldToPartitionCell } from '../../../world-partition/CellRecord.js';

const MIN_APPROACH_METRES = 12;

function boundedPoint(focus, point, maxLead) {
  const dx = point.x - focus.x;
  const dz = point.z - focus.z;
  const distance = Math.hypot(dx, dz);
  if (!Number.isFinite(distance) || distance < MIN_APPROACH_METRES) return null;
  const scale = Math.min(1, maxLead / distance);
  return { x: focus.x + dx * scale, z: focus.z + dz * scale };
}

/** Existing renderer radius remains authoritative; only preparation uses partition predictions. */
export function settlementApproach(partition, focus, legacyAhead, maxLead) {
  if (!partition?.config.enabled) {
    const point = legacyAhead && boundedPoint(focus, legacyAhead, maxLead);
    return { points: point ? [point] : [], limit: Infinity };
  }
  const { prediction } = partition.config;
  const limit = prediction.maxCorridorSteps;
  const empty = { points: [], limit };
  if (partition.hidden || partition.disposed || partition.lastBudgetStatus?.pauseSpeculativeWorkers
      || partition.lastBudgetStatus?.cancelSpeculativeWork || !prediction.enabled || !partition.lastDesired) return empty;
  const { cx, cz } = worldToPartitionCell(focus.x, focus.z, partition.cellSizeMeters, { invertZ: partition.invertZ });
  const desired = partition.lastDesired;
  if (desired.byKey.get(partitionCellKey(cx, cz))?.tier !== PRIORITY_TIER.CRITICAL) return empty;
  const points = [];
  const add = point => {
    const bounded = boundedPoint(focus, point, maxLead);
    if (bounded && points.length < limit && !points.some(p => Math.hypot(p.x - bounded.x, p.z - bounded.z) < MIN_APPROACH_METRES)) points.push(bounded);
  };
  const primary = partition.sources?.get('primary');
  if (primary && Math.hypot(primary.worldPosition.x - focus.x, primary.worldPosition.z - focus.z) <= partition.cellSizeMeters) {
    add(predictSourcePosition(primary, desired.lookaheadSeconds, prediction));
  }
  for (const candidate of desired.candidates) {
    if (points.length >= limit) break;
    if (candidate.tier !== PRIORITY_TIER.PREDICTED && candidate.tier !== PRIORITY_TIER.VISIBLE) continue;
    const { minX, maxX, minZ, maxZ, centerX, centerZ } = candidate.bounds;
    const distance = Math.hypot(Math.max(minX - focus.x, 0, focus.x - maxX), Math.max(minZ - focus.z, 0, focus.z - maxZ));
    if (distance > maxLead) continue;
    add({ x: centerX, z: centerZ });
  }
  return { points, limit };
}

/** Deduplicate overlapping queries by canonical settlement ID and rank by current distance. */
export function predictedSettlementEntries(field, focus, approach, tileSize, radius, skip = () => false) {
  if (!field || !approach.points.length) return [];
  const entries = new Map();
  for (const point of approach.points) {
    for (const { entry } of field.entriesNear(point.x / tileSize, -point.z / tileSize, radius / tileSize)) {
      const { settlement } = entry;
      if (entries.has(settlement.id) || skip(entry)) continue;
      const distance = Math.hypot(settlement.cellX * tileSize - focus.x, -settlement.cellZ * tileSize - focus.z);
      entries.set(settlement.id, { entry, distance });
    }
  }
  return [...entries.values()].sort((a, b) => a.distance - b.distance).slice(0, approach.limit);
}
