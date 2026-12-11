const BUILD_QUEUES = [
  'grass', 'flower', 'tree', 'rock', 'bush', 'detail', 'aquatic', 'tropical',
];

export const DEFAULT_PREPARED_HIGH_WATERMARK = 32;
export const DEFAULT_PREPARED_LOW_WATERMARK = 16;

function assertWatermarks(highWatermark, lowWatermark) {
  if (!Number.isSafeInteger(highWatermark) || highWatermark < 1) {
    throw new Error('preparedHighWatermark must be a positive integer.');
  }
  if (!Number.isSafeInteger(lowWatermark) || lowWatermark < 0) {
    throw new Error('preparedLowWatermark must be a non-negative integer.');
  }
  if (lowWatermark >= highWatermark) {
    throw new Error('preparedLowWatermark must be strictly below preparedHighWatermark.');
  }
}

/**
 * Counts prepared-but-unpublished work waiting on main-thread publication so
 * speculative worker prefetch can pause before saturating the publication queue.
 */
export function countPreparedBacklog(surface) {
  if (!surface) return 0;
  let total = 0;
  total += surface.terrainView?.commitQueue?.size ?? 0;
  total += surface.terrainView?.drawPreparation?.pending?.size ?? 0;
  total += surface.terrainView?.objectView?.pendingObjectUpdates?.size ?? 0;
  // Count only completed placement pages awaiting main-thread flush, never in-flight
  // worker requests (pending) or manifest queues waiting on them — counting worker-
  // gated queues here creates a circular deadlock once backpressure pauses workers.
  const pp = surface.preparedPlacement;
  total += pp ? Math.max(0, (pp.completed?.length ?? 0) - (pp.completedHead ?? 0)) : 0;
  total += surface.variantResidency?.pendingApplies?.length ?? 0;
  // Jobs waiting on a placement page are worker-gated too: counting them closes the
  // same cycle (backlog holds backpressure, backpressure holds the page).
  for (const name of BUILD_QUEUES) {
    const queue = surface[`${name}BuildQueue`];
    total += queue?.readySize ?? queue?.size ?? 0;
  }
  total += surface.meadowGrass?.blades?.staleTiles?.length ?? 0;
  total += surface.meadowGrass?.cards?.staleTiles?.length ?? 0;
  return total;
}

/**
 * Hysteresis gate for prepared-result backpressure.
 * Activates at highWatermark and releases only after draining to lowWatermark,
 * while always allowing player-critical work (priority <= criticalPriority).
 */
export class StreamingBackpressure {
  constructor({
    highWatermark = DEFAULT_PREPARED_HIGH_WATERMARK,
    lowWatermark = DEFAULT_PREPARED_LOW_WATERMARK,
    criticalPriority = 1,
  } = {}) {
    assertWatermarks(highWatermark, lowWatermark);
    if (!Number.isFinite(criticalPriority) || criticalPriority < 0) {
      throw new Error('criticalPriority must be a non-negative finite number.');
    }
    this.highWatermark = highWatermark;
    this.lowWatermark = lowWatermark;
    this.criticalPriority = criticalPriority;
    this.active = false;
    this.lastBacklog = 0;
    this.activations = 0;
  }

  update(backlogCount) {
    const count = Number.isFinite(backlogCount) && backlogCount > 0 ? backlogCount : 0;
    this.lastBacklog = count;
    const wasActive = this.active;
    if (!this.active && count >= this.highWatermark) {
      this.active = true;
      this.activations += 1;
    } else if (this.active && count <= this.lowWatermark) {
      this.active = false;
    }
    return { active: this.active, released: wasActive && !this.active, backlog: count };
  }

  shouldDefer(priority) {
    if (!this.active) return false;
    const value = Number.isFinite(priority) ? priority : Number.POSITIVE_INFINITY;
    return value > this.criticalPriority;
  }

  reset() {
    this.active = false;
    this.lastBacklog = 0;
  }
}
