/**
 * Canonical cell coordinates, stable IDs, and cell lifecycle state machine
 * for the Drusniel World Partition system.
 *
 * Identity is always in canonical world space, never floating-origin render space.
 */

export const CELL_STATE = Object.freeze({
  UNLOADED: 'UNLOADED',
  REQUESTED: 'REQUESTED',
  GENERATING_LOADING: 'GENERATING_LOADING',
  CPU_READY: 'CPU_READY',
  GPU_READY: 'GPU_READY',
  ACTIVE: 'ACTIVE',
  RETAINED: 'RETAINED',
  EVICTING: 'EVICTING',
  FAILED: 'FAILED',
});

export const VALID_CELL_TRANSITIONS = Object.freeze({
  [CELL_STATE.UNLOADED]: Object.freeze(new Set([CELL_STATE.REQUESTED])),
  [CELL_STATE.REQUESTED]: Object.freeze(new Set([
    CELL_STATE.GENERATING_LOADING,
    CELL_STATE.CPU_READY,
    CELL_STATE.FAILED,
    CELL_STATE.EVICTING,
    CELL_STATE.UNLOADED,
  ])),
  [CELL_STATE.GENERATING_LOADING]: Object.freeze(new Set([
    CELL_STATE.CPU_READY,
    CELL_STATE.FAILED,
    CELL_STATE.EVICTING,
    CELL_STATE.UNLOADED,
  ])),
  [CELL_STATE.CPU_READY]: Object.freeze(new Set([
    CELL_STATE.GPU_READY,
    CELL_STATE.FAILED,
    CELL_STATE.EVICTING,
    CELL_STATE.UNLOADED,
  ])),
  [CELL_STATE.GPU_READY]: Object.freeze(new Set([
    CELL_STATE.ACTIVE,
    CELL_STATE.RETAINED,
    CELL_STATE.FAILED,
    CELL_STATE.EVICTING,
    CELL_STATE.UNLOADED,
  ])),
  [CELL_STATE.ACTIVE]: Object.freeze(new Set([
    CELL_STATE.RETAINED,
    CELL_STATE.EVICTING,
    CELL_STATE.FAILED,
  ])),
  [CELL_STATE.RETAINED]: Object.freeze(new Set([
    CELL_STATE.ACTIVE,
    CELL_STATE.EVICTING,
    CELL_STATE.UNLOADED,
  ])),
  [CELL_STATE.EVICTING]: Object.freeze(new Set([
    CELL_STATE.UNLOADED,
    CELL_STATE.REQUESTED,
  ])),
  [CELL_STATE.FAILED]: Object.freeze(new Set([
    CELL_STATE.REQUESTED,
    CELL_STATE.EVICTING,
    CELL_STATE.UNLOADED,
  ])),
});

const DEFAULT_RETRY_BASE_MS = 500;
const DEFAULT_RETRY_MAX_MS = 16000;

function normalizeZero(value) {
  return Object.is(value, -0) ? 0 : value;
}

/**
 * Stable world-cell key using mathematical floor coordinates.
 */
export function partitionCellKey(cx, cz) {
  return `${normalizeZero(cx)}:${normalizeZero(cz)}`;
}

/**
 * Parse a `cx:cz` key back into integer coordinates.
 */
export function parsePartitionCellKey(key) {
  if (typeof key !== 'string') throw new Error('Partition cell key must be a string.');
  const sep = key.indexOf(':');
  if (sep <= 0 || sep === key.length - 1) throw new Error(`Invalid partition cell key: ${key}`);
  const cx = Number(key.slice(0, sep));
  const cz = Number(key.slice(sep + 1));
  if (!Number.isSafeInteger(cx) || !Number.isSafeInteger(cz)) {
    throw new Error(`Invalid partition cell coordinates in key: ${key}`);
  }
  return { cx: normalizeZero(cx), cz: normalizeZero(cz) };
}

/**
 * Convert canonical world metres `(worldX, worldZ)` to cell coordinates `(cx, cz)`.
 * Uses mathematical floor so negative coordinates map cleanly (`-1 -> -1`, `-64 -> -1`, `-65 -> -2`).
 *
 * When `invertZ` is true (Drusniel's chunk convention where world -Z is +chunkZ),
 * `cz = Math.floor(-worldZ / cellSizeMeters)`. Otherwise `cz = Math.floor(worldZ / cellSizeMeters)`.
 */
export function worldToPartitionCell(worldX, worldZ, cellSizeMeters, { invertZ = true } = {}) {
  if (!Number.isFinite(worldX) || !Number.isFinite(worldZ)) {
    throw new Error('World coordinates must be finite.');
  }
  if (!Number.isFinite(cellSizeMeters) || cellSizeMeters <= 0) {
    throw new Error('Cell size in metres must be positive.');
  }
  const cx = normalizeZero(Math.floor(worldX / cellSizeMeters));
  const cz = normalizeZero(Math.floor((invertZ ? -worldZ : worldZ) / cellSizeMeters));
  return { cx, cz };
}

/**
 * Canonical world-space AABB for a partition cell.
 */
export function partitionCellBounds(cx, cz, cellSizeMeters, { invertZ = true } = {}) {
  const minX = cx * cellSizeMeters;
  const maxX = minX + cellSizeMeters;
  let minZ;
  let maxZ;
  if (invertZ) {
    maxZ = -cz * cellSizeMeters;
    minZ = maxZ - cellSizeMeters;
  } else {
    minZ = cz * cellSizeMeters;
    maxZ = minZ + cellSizeMeters;
  }
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    centerX: (minX + maxX) * 0.5,
    centerZ: (minZ + maxZ) * 0.5,
  };
}

/**
 * Runtime residency record for a single WorldCell.
 * Holds presentation lifecycle state only — never authoritative RPG/world simulation state.
 */
export class CellRecord {
  constructor(cx, cz, cellSizeMeters, { invertZ = true } = {}) {
    this.cx = normalizeZero(cx);
    this.cz = normalizeZero(cz);
    this.key = partitionCellKey(this.cx, this.cz);
    this.cellSizeMeters = cellSizeMeters;
    this.bounds = partitionCellBounds(this.cx, this.cz, cellSizeMeters, { invertZ });

    this.state = CELL_STATE.UNLOADED;
    this.generation = 0;

    // Priority & demand metadata (updated every evaluation pass)
    this.priorityTier = 5; // EVICTABLE
    this.score = -Infinity;
    this.wasPrefetched = false;
    this.becameDemanded = false;
    this.readyBeforeDemand = false;
    this.lastDemandedAt = 0;

    // Stage timestamps (ms)
    this.requestedAt = null;
    this.loadingStartedAt = null;
    this.cpuReadyAt = null;
    this.gpuReadyAt = null;
    this.activatedAt = null;
    this.retainedAt = null;
    this.failedAt = null;

    // Failure & exponential backoff
    this.retryCount = 0;
    this.nextRetryAt = null;
    this.lastError = null;

    // HLOD proxy handoff flag: proxy stays visible until replacement is GPU_READY
    this.proxyVisible = true;

    // Per-provider residency slices: providerId -> { state, generation, payload, cpuBytes, gpuBytes }
    this.providers = new Map();

    // Active abort controller for in-flight async work
    this.abortController = null;
  }

  get cpuBytes() {
    let total = 0;
    for (const slice of this.providers.values()) total += slice.cpuBytes || 0;
    return total;
  }

  get gpuBytes() {
    let total = 0;
    for (const slice of this.providers.values()) total += slice.gpuBytes || 0;
    return total;
  }

  get isResident() {
    return this.state === CELL_STATE.ACTIVE || this.state === CELL_STATE.RETAINED;
  }

  get isInFlight() {
    return this.state === CELL_STATE.REQUESTED
      || this.state === CELL_STATE.GENERATING_LOADING
      || this.state === CELL_STATE.CPU_READY;
  }

  transition(nextState, now = performance.now()) {
    if (this.state === nextState) return true;
    const allowed = VALID_CELL_TRANSITIONS[this.state];
    if (!allowed || !allowed.has(nextState)) {
      throw new Error(`Invalid CellRecord transition for ${this.key}: ${this.state} -> ${nextState}`);
    }
    this.state = nextState;

    switch (nextState) {
      case CELL_STATE.REQUESTED:
        this.generation += 1;
        this.requestedAt = now;
        this.loadingStartedAt = null;
        this.cpuReadyAt = null;
        this.gpuReadyAt = null;
        this.activatedAt = null;
        this.retainedAt = null;
        this.failedAt = null;
        this.lastError = null;
        this.nextRetryAt = null;
        this.abortController = typeof AbortController === 'function' ? new AbortController() : null;
        break;
      case CELL_STATE.GENERATING_LOADING:
        this.loadingStartedAt = now;
        break;
      case CELL_STATE.CPU_READY:
        this.cpuReadyAt = now;
        break;
      case CELL_STATE.GPU_READY:
        this.gpuReadyAt = now;
        break;
      case CELL_STATE.ACTIVE:
        this.activatedAt = now;
        this.retainedAt = null;
        this.retryCount = 0;
        this.nextRetryAt = null;
        this.lastError = null;
        this.proxyVisible = false;
        break;
      case CELL_STATE.RETAINED:
        this.retainedAt = now;
        break;
      case CELL_STATE.EVICTING:
        this.abortInFlight();
        this.proxyVisible = true;
        break;
      case CELL_STATE.UNLOADED:
        this.abortInFlight();
        this.providers.clear();
        this.proxyVisible = true;
        this.retainedAt = null;
        break;
      case CELL_STATE.FAILED:
        this.failedAt = now;
        this.abortInFlight();
        this.proxyVisible = true;
        break;
      default:
        break;
    }
    return true;
  }

  markFailed(error, now = performance.now(), {
    baseDelayMs = DEFAULT_RETRY_BASE_MS,
    maxDelayMs = DEFAULT_RETRY_MAX_MS,
  } = {}) {
    this.lastError = error ?? new Error('Unknown cell failure');
    this.retryCount += 1;
    const delay = Math.min(maxDelayMs, baseDelayMs * (2 ** Math.min(10, this.retryCount - 1)));
    this.nextRetryAt = now + delay;
    if (this.state !== CELL_STATE.FAILED) {
      this.transition(CELL_STATE.FAILED, now);
    } else {
      this.failedAt = now;
    }
  }

  canRetry(now = performance.now()) {
    return this.state === CELL_STATE.FAILED
      && this.nextRetryAt !== null
      && now >= this.nextRetryAt;
  }

  abortInFlight() {
    if (this.abortController) {
      try {
        this.abortController.abort();
      } catch {
        // Ignore abort listener errors.
      }
      this.abortController = null;
    }
  }

  isGenerationCurrent(generation) {
    return generation === this.generation;
  }
}
