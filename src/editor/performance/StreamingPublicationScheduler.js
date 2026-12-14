import { PerfCounters } from './qa/PerfCounters.js';

export const StreamingTaskResult = Object.freeze({
  DONE: 'done',
  CONTINUE: 'continue',
  BLOCKED: 'blocked',
});

export const DEFAULT_AGING_INTERVAL_MS = 250;
export const DEFAULT_STARVATION_MS = 2000;
const STARVATION_PROMOTION = 1000;
const STARVED_SLICE_MS = 0.5;
// A lane holding a frame reservation already owns its time: it runs first, before shouldYield.
const RESERVED_PROMOTION = 2 * STARVATION_PROMOTION;

const IDLE_FRAME_STATS = Object.freeze({
  cpuMs: 0,
  slices: 0,
  completed: 0,
  queued: 0,
  maxWaitMs: 0,
  starvedRuns: 0,
  skippedByUploadBudget: 0,
});

function assertPositiveFinite(name, value) {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be a positive finite number.`);
  }
}

function compareRanked(left, right) {
  return left.effectivePriority - right.effectivePriority
    || left.entry.sequence - right.entry.sequence;
}

function readEstimatedUploadBytes(entry) {
  const value = typeof entry.estimatedUploadBytes === 'function'
    ? entry.estimatedUploadBytes()
    : entry.estimatedUploadBytes;
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Coordinates cross-subsystem deferred publication over one shared frame budget.
 *
 * Subsystems register persistent publication lanes (terrain commits, draw
 * preparation, construction, settlements, far terrain, roadside details,
 * minimap) or enqueue ad-hoc tasks. Each frame, eligible work is ranked by
 * base priority, dynamic urgency offset, and waiting-time aging with starvation
 * promotion, while honoring both CPU time and upload-byte budgets with zero
 * steady-state per-frame allocations.
 */
export class StreamingPublicationScheduler {
  constructor({
    agingIntervalMs = DEFAULT_AGING_INTERVAL_MS,
    starvationMs = DEFAULT_STARVATION_MS,
    clock = () => performance.now(),
    logger = console,
  } = {}) {
    assertPositiveFinite('agingIntervalMs', agingIntervalMs);
    assertPositiveFinite('starvationMs', starvationMs);
    if (typeof clock !== 'function') {
      throw new Error('StreamingPublicationScheduler clock must be a function.');
    }
    this.agingIntervalMs = agingIntervalMs;
    this.starvationMs = starvationMs;
    this.clock = clock;
    this.logger = logger;
    this.lanes = new Map();
    this.tasks = new Map();
    this.sequence = 0;
    this.frameStats = IDLE_FRAME_STATS;
    this.rankedScratch = [];
    this.rankPool = [];
    this.staleTasksScratch = [];
    this.starvedDeadline = null;
    this.starvedYield = () => this.clock() >= this.starvedDeadline;
    this.sliceArg = {
      shouldYield: null,
      budget: null,
      starved: false,
      starvedBudgetMs: 0,
      context: null,
    };
    this.activeStats = {
      cpuMs: 0,
      slices: 0,
      completed: 0,
      queued: 0,
      maxWaitMs: 0,
      starvedRuns: 0,
      skippedByUploadBudget: 0,
    };
  }

  /** Register a persistent subsystem publication lane. */
  registerLane(lane) {
    if (!lane?.key || typeof lane.runSlice !== 'function') {
      throw new Error('A publication lane requires key and runSlice.');
    }
    const entry = {
      key: lane.key,
      kind: lane.kind ?? lane.key,
      basePriority: Number.isFinite(lane.basePriority) ? lane.basePriority : 0,
      hasWork: typeof lane.hasWork === 'function' ? lane.hasWork : () => true,
      priorityOffset: typeof lane.priorityOffset === 'function' ? lane.priorityOffset : null,
      holdsReservation: typeof lane.holdsReservation === 'function' ? lane.holdsReservation : null,
      isCurrent: typeof lane.isCurrent === 'function' ? lane.isCurrent : null,
      estimatedUploadBytes: lane.estimatedUploadBytes ?? 0,
      runSlice: lane.runSlice,
      persistent: true,
      waitingSince: null,
      sequence: this.sequence++,
      runs: 0,
      totalCpuMs: 0,
      maxSliceMs: 0,
    };
    this.lanes.set(entry.key, entry);
    return entry;
  }

  /** Snapshot cumulative per-lane CPU timing and run counts for diagnostics. */
  getLaneStats() {
    const stats = {};
    for (const lane of this.lanes.values()) {
      stats[lane.key] = {
        kind: lane.kind,
        runs: lane.runs,
        totalCpuMs: Math.round(lane.totalCpuMs * 1000) / 1000,
        maxSliceMs: Math.round(lane.maxSliceMs * 1000) / 1000,
      };
    }
    return stats;
  }

  unregisterLane(key) {
    return this.lanes.delete(key);
  }

  /** Enqueue a one-shot or resumable publication task (replaces existing key). */
  enqueue(task) {
    if (!task?.key || typeof task.runSlice !== 'function') {
      throw new Error('A publication task requires key and runSlice.');
    }
    const previous = this.tasks.get(task.key);
    const entry = {
      key: task.key,
      kind: task.kind ?? 'task',
      basePriority: Number.isFinite(task.priority) ? task.priority : 0,
      hasWork: () => true,
      priorityOffset: typeof task.priorityOffset === 'function' ? task.priorityOffset : null,
      isCurrent: typeof task.isCurrent === 'function' ? task.isCurrent : null,
      cancel: typeof task.cancel === 'function' ? task.cancel : null,
      estimatedUploadBytes: task.estimatedUploadBytes ?? 0,
      runSlice: task.runSlice,
      persistent: false,
      waitingSince: task.enqueuedAt ?? this.clock(),
      sequence: this.sequence++,
    };
    this.tasks.set(entry.key, entry);
    if (previous) this.#cancelTask(previous);
    return entry;
  }

  cancel(key) {
    const task = this.tasks.get(key);
    if (!task) return false;
    return this.#removeTask(task, true);
  }

  #removeTask(task, cancel = false) {
    if (this.tasks.get(task.key) !== task) return false;
    this.tasks.delete(task.key);
    if (cancel) this.#cancelTask(task);
    return true;
  }

  #cancelTask(task) {
    try {
      task.cancel?.();
    } catch (error) {
      this.logger.error('Streaming publication cancellation failed.', { key: task.key, error });
    }
  }

  /** Reset waiting timestamps after a background-tab pause so idle wall time does not trigger starvation. */
  resetWaitTimers() {
    const now = this.clock();
    for (const lane of this.lanes.values()) {
      if (lane.waitingSince !== null) lane.waitingSince = now;
    }
    for (const task of this.tasks.values()) {
      task.waitingSince = now;
    }
  }

  /** Cancel queued one-shot tasks and reset lane wait timers on a camera cut / teleport. */
  invalidateGeneration() {
    // Detach the old generation before callbacks can enqueue replacement work.
    const obsolete = this.tasks;
    this.tasks = new Map();
    this.resetWaitTimers();
    for (const task of obsolete.values()) this.#cancelTask(task);
  }

  acquireRankSlot(index, entry, now) {
    let slot = this.rankPool[index];
    if (!slot) {
      slot = { entry: null, waitMs: 0, starved: false, reserved: false, effectivePriority: 0 };
      this.rankPool[index] = slot;
    }
    const waitMs = Math.max(0, now - (entry.waitingSince ?? now));
    const starved = waitMs >= this.starvationMs;
    const ageBonus = Math.floor(waitMs / this.agingIntervalMs);
    const offset = entry.priorityOffset ? entry.priorityOffset() : 0;
    const reserved = entry.holdsReservation?.() === true;
    slot.entry = entry;
    slot.waitMs = waitMs;
    slot.starved = starved;
    slot.reserved = reserved;
    slot.effectivePriority = entry.basePriority + offset - ageBonus - (starved ? STARVATION_PROMOTION : 0)
      - (reserved ? RESERVED_PROMOTION : 0);
    return slot;
  }

  runFrame({ budget, context = null } = {}) {
    if (!budget) throw new Error('StreamingPublicationScheduler.runFrame requires a budget.');
    const now = this.clock();
    const ranked = this.rankedScratch;
    ranked.length = 0;
    let maxWaitMs = 0;

    for (const lane of this.lanes.values()) {
      if (lane.isCurrent && !lane.isCurrent()) {
        lane.waitingSince = null;
        continue;
      }
      if (!lane.hasWork()) {
        lane.waitingSince = null;
        continue;
      }
      if (lane.waitingSince === null) lane.waitingSince = now;
      const slot = this.acquireRankSlot(ranked.length, lane, now);
      if (slot.waitMs > maxWaitMs) maxWaitMs = slot.waitMs;
      ranked.push(slot);
    }

    if (this.tasks.size > 0) {
      const stale = this.staleTasksScratch;
      stale.length = 0;
      for (const task of this.tasks.values()) {
        if (task.isCurrent && !task.isCurrent()) {
          stale.push(task);
          continue;
        }
        const slot = this.acquireRankSlot(ranked.length, task, now);
        if (slot.waitMs > maxWaitMs) maxWaitMs = slot.waitMs;
        ranked.push(slot);
      }
      for (let i = 0; i < stale.length; i += 1) {
        this.#removeTask(stale[i], true);
      }
      stale.length = 0;
    }

    const queued = ranked.length;
    if (queued === 0) {
      PerfCounters.set('publicationSchedulerCpuMs', 0);
      PerfCounters.set('publicationSchedulerSlices', 0);
      PerfCounters.set('publicationSchedulerQueued', 0);
      PerfCounters.set('publicationSchedulerMaxWaitMs', 0);
      this.frameStats = IDLE_FRAME_STATS;
      return this.frameStats;
    }

    if (queued > 1) ranked.sort(compareRanked);

    let slices = 0;
    let completed = 0;
    let starvedRuns = 0;
    let skippedByUploadBudget = 0;
    let totalCpuMs = 0;

    for (let i = 0; i < queued; i += 1) {
      const item = ranked[i];
      // The reservation debited the shared allowance, so shouldYield is already true for its owner.
      if (budget.shouldYield() && !item.starved && !item.reserved) break;
      const { entry } = item;
      const registry = entry.persistent ? this.lanes : this.tasks;
      if (registry.get(entry.key) !== entry) continue;
      if (entry.isCurrent && !entry.isCurrent()) {
        if (entry.persistent) entry.waitingSince = null;
        else this.#removeTask(entry, true);
        continue;
      }

      const estimatedBytes = readEstimatedUploadBytes(entry);
      if (estimatedBytes > 0
          && slices > 0
          && !item.starved
          && !item.reserved
          && typeof budget.canPublish === 'function'
          && !budget.canPublish(estimatedBytes)) {
        skippedByUploadBudget += 1;
        continue;
      }

      try {
        const starvedDeadline = item.starved && budget.shouldYield()
          ? this.clock() + STARVED_SLICE_MS
          : null;
        this.starvedDeadline = starvedDeadline;
        const sliceArg = this.sliceArg;
        sliceArg.shouldYield = starvedDeadline === null ? budget.shouldYield : this.starvedYield;
        sliceArg.budget = budget;
        sliceArg.starved = item.starved;
        sliceArg.starvedBudgetMs = starvedDeadline === null ? 0 : STARVED_SLICE_MS;
        sliceArg.context = context;
        const sliceStartedAt = this.clock();
        const result = budget.run(() => entry.runSlice(sliceArg));
        const sliceMs = Math.max(0, this.clock() - sliceStartedAt);
        totalCpuMs += sliceMs;
        if (entry.persistent) {
          entry.runs += 1;
          entry.totalCpuMs += sliceMs;
          if (sliceMs > entry.maxSliceMs) entry.maxSliceMs = sliceMs;
        }
        slices += 1;
        if (item.starved) starvedRuns += 1;

        if (entry.persistent) {
          if (result === StreamingTaskResult.DONE || !entry.hasWork()) {
            entry.waitingSince = null;
            completed += 1;
          } else {
            // A lane that just received a turn is no longer waiting; reset its wait clock
            // so only lanes skipped across frames accumulate aging/starvation time.
            entry.waitingSince = this.clock();
          }
        } else if (result === StreamingTaskResult.DONE) {
          this.#removeTask(entry);
          completed += 1;
        } else if (result === StreamingTaskResult.BLOCKED) {
          this.#removeTask(entry);
        } else {
          entry.waitingSince = this.clock();
        }
      } catch (error) {
        if (entry.persistent) entry.waitingSince = null;
        else this.#removeTask(entry, true);
        this.logger.error('Streaming publication task failed.', {
          key: entry.key,
          kind: entry.kind,
          error,
        });
      } finally {
        this.starvedDeadline = null;
        this.sliceArg.shouldYield = null;
        this.sliceArg.budget = null;
        this.sliceArg.context = null;
      }

      if (budget.shouldYield()) break;
    }

    for (let i = 0; i < queued; i += 1) {
      ranked[i].entry = null;
    }
    ranked.length = 0;

    PerfCounters.set('publicationSchedulerCpuMs', Math.round(totalCpuMs * 1000) / 1000);
    PerfCounters.set('publicationSchedulerSlices', slices);
    PerfCounters.set('publicationSchedulerQueued', queued);
    PerfCounters.set('publicationSchedulerMaxWaitMs', Math.round(maxWaitMs));
    if (starvedRuns > 0) PerfCounters.inc('publicationSchedulerStarvedRuns', starvedRuns);
    if (skippedByUploadBudget > 0) PerfCounters.inc('publicationSchedulerUploadSkips', skippedByUploadBudget);

    const stats = this.activeStats;
    stats.cpuMs = totalCpuMs;
    stats.slices = slices;
    stats.completed = completed;
    stats.queued = queued;
    stats.maxWaitMs = maxWaitMs;
    stats.starvedRuns = starvedRuns;
    stats.skippedByUploadBudget = skippedByUploadBudget;
    this.frameStats = stats;
    return this.frameStats;
  }
}
