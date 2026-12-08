import { PerfCounters } from './qa/PerfCounters.js';

export const StreamingTaskResult = Object.freeze({
  DONE: 'done',
  CONTINUE: 'continue',
  BLOCKED: 'blocked',
});

export const DEFAULT_AGING_INTERVAL_MS = 250;
export const DEFAULT_STARVATION_MS = 2000;
const STARVATION_PROMOTION = 1000;

function assertPositiveFinite(name, value) {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be a positive finite number.`);
  }
}

/**
 * Coordinates cross-subsystem deferred publication over one shared frame budget.
 *
 * Subsystems register persistent publication lanes (terrain commits, draw
 * preparation, construction, settlements, far terrain, roadside details) or
 * enqueue ad-hoc tasks. Each frame, eligible work is ranked by base priority,
 * dynamic urgency offset, and waiting-time aging with starvation promotion so
 * high-priority work runs first without starving lower-priority lanes.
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
    this.frameStats = null;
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
      isCurrent: typeof lane.isCurrent === 'function' ? lane.isCurrent : null,
      runSlice: lane.runSlice,
      persistent: true,
      waitingSince: null,
      sequence: this.sequence++,
    };
    this.lanes.set(entry.key, entry);
    return entry;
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
    previous?.cancel?.();
    const entry = {
      key: task.key,
      kind: task.kind ?? 'task',
      basePriority: Number.isFinite(task.priority) ? task.priority : 0,
      hasWork: () => true,
      priorityOffset: typeof task.priorityOffset === 'function' ? task.priorityOffset : null,
      isCurrent: typeof task.isCurrent === 'function' ? task.isCurrent : null,
      cancel: typeof task.cancel === 'function' ? task.cancel : null,
      runSlice: task.runSlice,
      persistent: false,
      waitingSince: task.enqueuedAt ?? this.clock(),
      sequence: this.sequence++,
    };
    this.tasks.set(entry.key, entry);
    return entry;
  }

  cancel(key) {
    const task = this.tasks.get(key);
    if (!task) return false;
    this.tasks.delete(key);
    task.cancel?.();
    return true;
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
    for (const task of this.tasks.values()) {
      task.cancel?.();
    }
    this.tasks.clear();
    this.resetWaitTimers();
  }

  runFrame({ budget, context = null } = {}) {
    if (!budget) throw new Error('StreamingPublicationScheduler.runFrame requires a budget.');
    const now = this.clock();
    const candidates = [];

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
      candidates.push(lane);
    }

    for (const task of [...this.tasks.values()]) {
      if (task.isCurrent && !task.isCurrent()) {
        this.tasks.delete(task.key);
        continue;
      }
      candidates.push(task);
    }

    let maxWaitMs = 0;
    const ranked = candidates.map((entry) => {
      const waitMs = Math.max(0, now - (entry.waitingSince ?? now));
      if (waitMs > maxWaitMs) maxWaitMs = waitMs;
      const starved = waitMs >= this.starvationMs;
      const ageBonus = Math.floor(waitMs / this.agingIntervalMs);
      const offset = entry.priorityOffset ? entry.priorityOffset() : 0;
      const effectivePriority = entry.basePriority + offset - ageBonus - (starved ? STARVATION_PROMOTION : 0);
      return { entry, waitMs, starved, effectivePriority };
    });

    ranked.sort((left, right) => left.effectivePriority - right.effectivePriority
      || left.entry.sequence - right.entry.sequence);

    let slices = 0;
    let completed = 0;
    let starvedRuns = 0;

    for (const item of ranked) {
      if (budget.shouldYield() && !item.starved) break;
      const { entry } = item;
      if (!entry.persistent && this.tasks.get(entry.key) !== entry) continue;
      if (entry.isCurrent && !entry.isCurrent()) {
        if (entry.persistent) entry.waitingSince = null;
        else this.tasks.delete(entry.key);
        continue;
      }

      try {
        const starvedSliceMs = 0.5;
        const starvedDeadline = item.starved && budget.shouldYield()
          ? this.clock() + starvedSliceMs
          : null;
        const sliceShouldYield = starvedDeadline === null
          ? budget.shouldYield
          : () => this.clock() >= starvedDeadline;
        const result = budget.run(() => entry.runSlice({
          shouldYield: sliceShouldYield,
          budget,
          starved: item.starved,
          starvedBudgetMs: starvedDeadline === null ? 0 : starvedSliceMs,
          context,
        }));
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
          this.tasks.delete(entry.key);
          completed += 1;
        } else if (result === StreamingTaskResult.BLOCKED) {
          this.tasks.delete(entry.key);
        } else {
          entry.waitingSince = this.clock();
        }
      } catch (error) {
        if (entry.persistent) entry.waitingSince = null;
        else this.tasks.delete(entry.key);
        this.logger.error('Streaming publication task failed.', {
          key: entry.key,
          kind: entry.kind,
          error,
        });
      }

      if (budget.shouldYield()) break;
    }

    PerfCounters.set('publicationSchedulerSlices', slices);
    PerfCounters.set('publicationSchedulerQueued', ranked.length);
    PerfCounters.set('publicationSchedulerMaxWaitMs', Math.round(maxWaitMs));
    if (starvedRuns > 0) PerfCounters.inc('publicationSchedulerStarvedRuns', starvedRuns);

    this.frameStats = Object.freeze({
      slices,
      completed,
      queued: ranked.length,
      maxWaitMs,
      starvedRuns,
    });
    return this.frameStats;
  }
}
