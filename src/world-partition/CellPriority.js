/**
 * Latency-aware predictive lookahead, AABB time-to-arrival (TTA) scoring,
 * bounded priority tiers, and desired residency set computation.
 *
 * Supports A/B/C/D/E policy modes so predictive complexity can be benchmarked
 * directly against the baseline radius + fixed-lead policy:
 *   A: radius-only
 *   B: radius + fixed velocity lead
 *   C: radius + latency-adaptive velocity/acceleration lead
 *   D: C + camera/frustum visibility weighting
 *   E: D + explicit path corridor prediction
 */

import {
  partitionCellBounds,
  partitionCellKey,
  worldToPartitionCell,
} from './CellRecord.js';
import { STREAMING_SOURCE_TYPE } from './StreamingSourceTracker.js';

export const PRIORITY_TIER = Object.freeze({
  CRITICAL: 0,
  NEAR: 1,
  PREDICTED: 2,
  VISIBLE: 3,
  BACKGROUND: 4,
  EVICTABLE: 5,
});

export const PREDICTION_POLICY = Object.freeze({
  RADIUS_ONLY: 'A',
  FIXED_VELOCITY: 'B',
  LATENCY_ADAPTIVE: 'C',
  LATENCY_FRUSTUM: 'D',
  LATENCY_FRUSTUM_PATH: 'E',
});

export const DEFAULT_PREDICTION_CONFIG = Object.freeze({
  enabled: true,
  policy: PREDICTION_POLICY.LATENCY_FRUSTUM_PATH,
  fixedLeadSeconds: 1.5,
  minLookaheadSeconds: 0.5,
  maxLookaheadSeconds: 4.0,
  latencyPercentile: 0.95,
  safetyMarginSeconds: 0.35,
  accelerationMaxSeconds: 1.0,
  corridorHalfWidthCells: 1,
  maxCorridorSteps: 6,
  frustumHalfAngleCos: 0.45,
});

const TIER_BASE_SCORE = Object.freeze([1000, 700, 400, 200, 50, 0]);

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Compute adaptive lookahead horizon `T = clamp(L_95 + M, Tmin, Tmax)`.
 */
export function computeLookaheadSeconds(p95ReadinessSeconds, config = DEFAULT_PREDICTION_CONFIG) {
  const minT = config.minLookaheadSeconds ?? DEFAULT_PREDICTION_CONFIG.minLookaheadSeconds;
  const maxT = config.maxLookaheadSeconds ?? DEFAULT_PREDICTION_CONFIG.maxLookaheadSeconds;
  const margin = config.safetyMarginSeconds ?? DEFAULT_PREDICTION_CONFIG.safetyMarginSeconds;
  if (config.policy === PREDICTION_POLICY.RADIUS_ONLY || config.enabled === false) {
    return 0;
  }
  if (config.policy === PREDICTION_POLICY.FIXED_VELOCITY) {
    return Math.max(0, config.fixedLeadSeconds ?? DEFAULT_PREDICTION_CONFIG.fixedLeadSeconds);
  }
  const latency = Number.isFinite(p95ReadinessSeconds) && p95ReadinessSeconds > 0
    ? p95ReadinessSeconds
    : (config.fixedLeadSeconds ?? 1.0) - margin;
  return clamp(latency + margin, minT, maxT);
}

/**
 * Predict position `P(t) = P0 + V*t + 0.5*A*t_a^2` with acceleration time clamped.
 */
export function predictSourcePosition(source, lookaheadSeconds, config = DEFAULT_PREDICTION_CONFIG) {
  const t = Math.max(0, lookaheadSeconds);
  const ta = Math.min(t, config.accelerationMaxSeconds ?? DEFAULT_PREDICTION_CONFIG.accelerationMaxSeconds);
  const vx = source.velocity?.x ?? 0;
  const vz = source.velocity?.z ?? 0;
  // Ignore noisy acceleration when speed is very low (ordinary walking/standing).
  const speed = Math.hypot(vx, vz);
  const useAccel = speed > 2.5 && config.policy !== PREDICTION_POLICY.FIXED_VELOCITY;
  const ax = useAccel ? (source.acceleration?.x ?? 0) : 0;
  const az = useAccel ? (source.acceleration?.z ?? 0) : 0;
  return {
    x: source.worldPosition.x + vx * t + 0.5 * ax * ta * ta,
    z: source.worldPosition.z + vz * t + 0.5 * az * ta * ta,
  };
}

/**
 * Shortest vector & Euclidean distance from a point to a 2D AABB.
 */
export function distanceToCellAabb(worldX, worldZ, bounds) {
  const clampedX = clamp(worldX, bounds.minX, bounds.maxX);
  const clampedZ = clamp(worldZ, bounds.minZ, bounds.maxZ);
  const dx = clampedX - worldX;
  const dz = clampedZ - worldZ;
  return { dx, dz, distance: Math.hypot(dx, dz) };
}

/**
 * Approximate Time-To-Arrival (seconds) from a moving source to a cell AABB.
 * Returns `Infinity` when stationary or moving away from the cell.
 */
export function computeTimeToArrival(source, bounds) {
  const { dx, dz, distance } = distanceToCellAabb(source.worldPosition.x, source.worldPosition.z, bounds);
  if (distance <= 1e-6) return 0;
  const vx = source.velocity?.x ?? 0;
  const vz = source.velocity?.z ?? 0;
  const speed = Math.hypot(vx, vz);
  if (speed <= 0.25) return Number.POSITIVE_INFINITY;
  const dirX = dx / distance;
  const dirZ = dz / distance;
  const closingSpeed = vx * dirX + vz * dirZ;
  if (closingSpeed <= 0.1) return Number.POSITIVE_INFINITY;
  return distance / closingSpeed;
}

/**
 * Frustum / forward-cone alignment bonus in `[0, 1]`.
 */
export function computeForwardAlignment(source, bounds, frustumHalfAngleCos = 0.45) {
  const fx = source.forward?.x ?? 0;
  const fz = source.forward?.z ?? -1;
  const dx = bounds.centerX - source.worldPosition.x;
  const dz = bounds.centerZ - source.worldPosition.z;
  const dist = Math.hypot(dx, dz);
  if (dist <= 1e-6) return 1;
  const dot = (dx * fx + dz * fz) / dist;
  if (dot <= frustumHalfAngleCos) return 0;
  return (dot - frustumHalfAngleCos) / (1 - frustumHalfAngleCos);
}

/**
 * Score a candidate cell for a given tier, source, and optional waste/cost penalties.
 */
export function scoreCellCandidate({
  tier,
  distanceMeters,
  ttaSeconds,
  frustumAlignment = 0,
  pathBonus = 0,
  sourcePriority = 1,
  estimatedCostMs = 0,
  recentWaste = 0,
}) {
  const base = TIER_BASE_SCORE[tier] ?? 0;
  const distTerm = 120 / (1 + Math.max(0, distanceMeters) * 0.015);
  const ttaTerm = Number.isFinite(ttaSeconds) ? 140 / (1 + Math.max(0, ttaSeconds)) : 0;
  const frustumTerm = 45 * clamp(frustumAlignment, 0, 1);
  const pathTerm = 35 * clamp(pathBonus, 0, 1);
  const sourceTerm = 30 * sourcePriority;
  const costPenalty = 10 * Math.max(0, estimatedCostMs);
  const wastePenalty = 15 * Math.max(0, recentWaste);
  return base + distTerm + ttaTerm + frustumTerm + pathTerm + sourceTerm - costPenalty - wastePenalty;
}

function mergeCandidate(map, cx, cz, tier, score, reason, cellSizeMeters, invertZ) {
  const key = partitionCellKey(cx, cz);
  const existing = map.get(key);
  if (!existing) {
    map.set(key, {
      key,
      cx,
      cz,
      tier,
      score,
      reason,
      bounds: partitionCellBounds(cx, cz, cellSizeMeters, { invertZ }),
    });
    return;
  }
  if (tier < existing.tier || (tier === existing.tier && score > existing.score)) {
    existing.tier = tier;
    existing.score = score;
    existing.reason = reason;
  }
}

/**
 * Compute the desired residency set as:
 *   Desired = SafetyRing ∪ MotionCorridor ∪ VisibilitySet ∪ ExplicitSources
 *
 * Returns `{ lookaheadSeconds, candidates: Array<{ key, cx, cz, tier, score, reason, bounds }> }`
 * sorted from highest urgency (lowest tier, highest score) to lowest.
 */
export function computeDesiredResidency({
  sources,
  cellSizeMeters,
  safetyRadiusCells = 2,
  retentionRadiusCells = 3,
  p95ReadinessSeconds = null,
  predictionConfig = DEFAULT_PREDICTION_CONFIG,
  invertZ = true,
  recentWasteByKey = null,
}) {
  const cfg = { ...DEFAULT_PREDICTION_CONFIG, ...predictionConfig };
  const lookaheadSeconds = computeLookaheadSeconds(p95ReadinessSeconds, cfg);
  const policy = cfg.policy ?? PREDICTION_POLICY.LATENCY_FRUSTUM_PATH;
  const useVelocity = cfg.enabled !== false && policy !== PREDICTION_POLICY.RADIUS_ONLY;
  const useFrustum = cfg.enabled !== false
    && (policy === PREDICTION_POLICY.LATENCY_FRUSTUM || policy === PREDICTION_POLICY.LATENCY_FRUSTUM_PATH);
  const usePath = cfg.enabled !== false && policy === PREDICTION_POLICY.LATENCY_FRUSTUM_PATH;

  const candidates = new Map();

  for (const source of sources) {
    const originCell = worldToPartitionCell(
      source.worldPosition.x,
      source.worldPosition.z,
      cellSizeMeters,
      { invertZ },
    );

    const isCamera = source.type === STREAMING_SOURCE_TYPE.CAMERA;
    const isTeleport = source.type === STREAMING_SOURCE_TYPE.TELEPORT;
    const isPath = source.type === STREAMING_SOURCE_TYPE.PATH;

    // 1. Omnidirectional SafetyRing (non-camera sources)
    const ringRadius = isCamera ? 0 : Math.max(0, Math.floor(source.safetyRadius ?? safetyRadiusCells));
    if (!isCamera && !isPath) {
      for (let dz = -ringRadius; dz <= ringRadius; dz += 1) {
        for (let dx = -ringRadius; dx <= ringRadius; dx += 1) {
          const cx = originCell.cx + dx;
          const cz = originCell.cz + dz;
          const chebyshev = Math.max(Math.abs(dx), Math.abs(dz));
          const tier = (isTeleport && chebyshev <= 1) || chebyshev === 0
            ? PRIORITY_TIER.CRITICAL
            : (chebyshev <= 1 ? PRIORITY_TIER.NEAR : PRIORITY_TIER.NEAR);
          const bounds = partitionCellBounds(cx, cz, cellSizeMeters, { invertZ });
          const { distance } = distanceToCellAabb(source.worldPosition.x, source.worldPosition.z, bounds);
          const tta = computeTimeToArrival(source, bounds);
          const frustum = useFrustum ? computeForwardAlignment(source, bounds, cfg.frustumHalfAngleCos) : 0;
          const waste = recentWasteByKey?.get(partitionCellKey(cx, cz)) ?? 0;
          const score = scoreCellCandidate({
            tier,
            distanceMeters: distance,
            ttaSeconds: tta,
            frustumAlignment: frustum,
            sourcePriority: source.priority,
            recentWaste: waste,
          });
          mergeCandidate(candidates, cx, cz, tier, score, isTeleport ? 'teleport' : 'safety-ring', cellSizeMeters, invertZ);
        }
      }
    }

    // 2. MotionCorridor (velocity / acceleration lookahead for moving non-camera sources)
    const speed = Math.hypot(source.velocity?.x ?? 0, source.velocity?.z ?? 0);
    if (useVelocity && !isCamera && !isPath && lookaheadSeconds > 0 && speed > 0.5) {
      const predicted = predictSourcePosition(source, lookaheadSeconds, cfg);
      const leadDist = Math.hypot(predicted.x - source.worldPosition.x, predicted.z - source.worldPosition.z);
      const steps = clamp(Math.ceil(leadDist / (cellSizeMeters * 0.75)), 1, cfg.maxCorridorSteps);
      const halfWidth = Math.max(0, Math.floor(cfg.corridorHalfWidthCells ?? 1));

      for (let step = 1; step <= steps; step += 1) {
        const frac = step / steps;
        const sampleX = source.worldPosition.x + (predicted.x - source.worldPosition.x) * frac;
        const sampleZ = source.worldPosition.z + (predicted.z - source.worldPosition.z) * frac;
        const sampleCell = worldToPartitionCell(sampleX, sampleZ, cellSizeMeters, { invertZ });
        for (let dz = -halfWidth; dz <= halfWidth; dz += 1) {
          for (let dx = -halfWidth; dx <= halfWidth; dx += 1) {
            const cx = sampleCell.cx + dx;
            const cz = sampleCell.cz + dz;
            const bounds = partitionCellBounds(cx, cz, cellSizeMeters, { invertZ });
            const { distance } = distanceToCellAabb(source.worldPosition.x, source.worldPosition.z, bounds);
            const tta = computeTimeToArrival(source, bounds);
            const frustum = useFrustum ? computeForwardAlignment(source, bounds, cfg.frustumHalfAngleCos) : 0;
            const waste = recentWasteByKey?.get(partitionCellKey(cx, cz)) ?? 0;
            const tier = PRIORITY_TIER.PREDICTED;
            const score = scoreCellCandidate({
              tier,
              distanceMeters: distance,
              ttaSeconds: tta,
              frustumAlignment: frustum,
              sourcePriority: source.priority,
              recentWaste: waste,
            });
            mergeCandidate(candidates, cx, cz, tier, score, 'motion-corridor', cellSizeMeters, invertZ);
          }
        }
      }
    }

    // 3. VisibilitySet (camera frustum / forward cone contributes VISIBLE priority only)
    if (useFrustum && (isCamera || (source.visibilityRadius ?? 0) > 0)) {
      const visRadius = Math.max(1, Math.floor(source.visibilityRadius || retentionRadiusCells));
      for (let dz = -visRadius; dz <= visRadius; dz += 1) {
        for (let dx = -visRadius; dx <= visRadius; dx += 1) {
          const cx = originCell.cx + dx;
          const cz = originCell.cz + dz;
          const bounds = partitionCellBounds(cx, cz, cellSizeMeters, { invertZ });
          const align = computeForwardAlignment(source, bounds, cfg.frustumHalfAngleCos);
          if (align <= 0) continue;
          const { distance } = distanceToCellAabb(source.worldPosition.x, source.worldPosition.z, bounds);
          const waste = recentWasteByKey?.get(partitionCellKey(cx, cz)) ?? 0;
          const score = scoreCellCandidate({
            tier: PRIORITY_TIER.VISIBLE,
            distanceMeters: distance,
            ttaSeconds: Number.POSITIVE_INFINITY,
            frustumAlignment: align,
            sourcePriority: source.priority,
            recentWaste: waste,
          });
          mergeCandidate(candidates, cx, cz, PRIORITY_TIER.VISIBLE, score, 'visibility-frustum', cellSizeMeters, invertZ);
        }
      }
    }

    // 4. Explicit Path Waypoints (lower-priority corridor)
    if (usePath && Array.isArray(source.waypoints) && source.waypoints.length > 0) {
      for (let i = 0; i < source.waypoints.length; i += 1) {
        const wp = source.waypoints[i];
        if (!wp || !Number.isFinite(wp.x) || !Number.isFinite(wp.z)) continue;
        const wpCell = worldToPartitionCell(wp.x, wp.z, cellSizeMeters, { invertZ });
        const bounds = partitionCellBounds(wpCell.cx, wpCell.cz, cellSizeMeters, { invertZ });
        const { distance } = distanceToCellAabb(source.worldPosition.x, source.worldPosition.z, bounds);
        const pathBonus = 1 / (1 + i * 0.35);
        const waste = recentWasteByKey?.get(partitionCellKey(wpCell.cx, wpCell.cz)) ?? 0;
        const score = scoreCellCandidate({
          tier: PRIORITY_TIER.PREDICTED,
          distanceMeters: distance,
          ttaSeconds: Number.POSITIVE_INFINITY,
          pathBonus,
          sourcePriority: source.priority * 0.75,
          recentWaste: waste,
        });
        mergeCandidate(candidates, wpCell.cx, wpCell.cz, PRIORITY_TIER.PREDICTED, score, 'path-corridor', cellSizeMeters, invertZ);
      }
    }
  }

  const ordered = [...candidates.values()].sort((a, b) => (
    a.tier - b.tier
    || b.score - a.score
    || a.cz - b.cz
    || a.cx - b.cx
  ));

  return {
    lookaheadSeconds,
    candidates: ordered,
    byKey: candidates,
  };
}
