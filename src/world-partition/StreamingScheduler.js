/**
 * Central frame-budgeted StreamingScheduler — the single queueing authority for
 * terrain, vegetation, settlements, objects, shader preparation, GPU uploads, and eviction.
 *
 * Enforces:
 *  - Strict priority-tier ordering (CRITICAL/NEAR reserved capacity; never starved by speculative work)
 *  - Frame main-thread budget (`mainThreadBudgetMs` / `idleMainThreadBudgetMs`) and per-frame GPU commit cap
 *  - Bounded worker concurrency and max queued jobs
 *  - Stale generation/version rejection before any task commits
 *  - Page Visibility pause/resume (suspends speculative prediction & GPU prep when hidden)
 */

import { PRIORITY_TIER } from './CellPriority.js';

export const TASK_STAGE = Object.freeze({
  WORKER_DISPATCH: 'worker_dispatch',
  CPU_ACTIVATE: 'cpu_activate',
  SHADER_PREPARE: 'shader_prepare',
  GPU_UPLOAD: 'gpu_upload',
  ACTIVATE: 'activate',
  EVICT: 'evict',
});

export const DEFAULT_SCHEDULER_CONFIG = Object.freeze({
  mainThreadBudgetMs: 2.0,
  idleMainThreadBudgetMs: 5.0,
  maxGpuCommitsPerFrame: 1,
  maxGpuCommitsIdle: 4,
  workerConcurrency: 3,
  maxQueuedJobs: 24,
  reservedCriticalWorkerSlots: 1,
});

function compareTasks(a, b) {
  if (a.priorityTier !== b.priorityTier) return a.priorityTier - b.priorityTier;
  if (a.score !== b.score) return b.score - a.score;
  return a.sequence - b.sequence;
}

class TaskMinHeap {
  constructor() {
    this.items = [];
  }

  get length() {
    return this.items.length;
  }

  push(task) {
    this.items.push(task);
    this.#siftUp(this.items.length - 1);
  }

  peek() {
    return this.items[0] ?? null;
  }

  pop() {
    if (this.items.length === 0) return null;
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0) {
      this.items[0] = last;
      this.#siftDown(0);
    }
    return top;
  }

  rebuild() {
    for (let i = Math.floor(this.items.length / 2) - 1; i >= 0; i -= 1) {
      this.#siftDown(i);
    }
  }

  clear() {
    this.items.length = 0;
  }

  #siftUp(idx) {
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (compareTasks(this.items[idx], this.items[parent]) >= 0) break;
      const tmp = this.items[idx];
      this.items[idx] = this.items[parent];
      this.items[parent] = tmp;
      idx = parent;
    }
  }

  #siftDown(idx) {
    const n = this.items.length;
    for (;;) {
      const left = idx * 2 + 1;
      const right = left + 1;
      let best = idx;
      if (left < n && compareTasks(this.items[left], this.items[best]) < 0) best = left;
      if (right < n && compareTasks(this.items[right], this.items[best]) < 0) best = right;
      if (best === idx) break;
      const tmp = this.items[idx];
      this.items[idx] = this.items[best];
      this.items[best] = tmp;
      idx = best;
    }
  }
}

export class StreamingScheduler {
  constructor({
    config = {},
    getCurrentGeneration = () => 0,
    metrics = null,
    now = () => performance.now(),
  } = {}) {
    this.config = { ...DEFAULT_SCHEDULER_CONFIG, ...config };
    this.getCurrentGeneration = getCurrentGeneration;
    this.metrics = metrics;
    this.now = now;

    this.workerQueue = new TaskMinHeap();
    this.mainThreadQueue = new TaskMinHeap();
    this.activeWorkers = new Map(); // `${dedupeKey}#${generation}` -> task
    this.queuedTaskKeys = new Set(); // deduplicate pending tasks by `${stage}:${providerId}:${cellKey}`
    this.sequence = 0;
    this.clearVersion = 0;
    this.paused = false;
  }

  hasPendingTask(stage, providerId, cellKey) {
    return this.queuedTaskKeys.has(`${stage}:${providerId ?? 'core'}:${cellKey}`);
  }

  #hasCurrentActiveWorker(dedupeKey) {
    for (const activeTask of this.activeWorkers.values()) {
      if (this.taskDedupeKey(activeTask) === dedupeKey && this.isTaskCurrent(activeTask)) {
        return true;
      }
    }
    return false;
  }

  get workerInFlightCount() {
    return this.activeWorkers.size;
  }

  get workerQueuedCount() {
    return this.workerQueue.length;
  }

  get mainThreadQueuedCount() {
    return this.mainThreadQueue.length;
  }

  get workerUtilisation() {
    const cap = Math.max(1, this.config.workerConcurrency);
    return Math.min(1, this.activeWorkers.size / cap);
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
  }

  taskDedupeKey(task) {
    return `${task.stage}:${task.providerId ?? 'core'}:${task.cellKey}`;
  }

  /**
   * Submit a task to the central scheduler.
   * Rejects duplicate in-flight/queued tasks for the same `(stage, providerId, cellKey)`
   * and enforces `maxQueuedJobs` for speculative worker tasks.
   */
  enqueue(taskInput) {
    const stage = taskInput.stage ?? TASK_STAGE.CPU_ACTIVATE;
    const priorityTier = taskInput.priorityTier ?? PRIORITY_TIER.NEAR;
    const task = {
      cellKey: taskInput.cellKey,
      providerId: taskInput.providerId ?? 'core',
      generation: taskInput.generation ?? 0,
      stage,
      priorityTier,
      score: Number.isFinite(taskInput.score) ? taskInput.score : 0,
      estimatedCostMs: Number.isFinite(taskInput.estimatedCostMs) ? taskInput.estimatedCostMs : 0.25,
      resourceVersion: taskInput.resourceVersion ?? 0,
      abortController: taskInput.abortController ?? null,
      run: taskInput.run,
      onStale: taskInput.onStale ?? null,
      onError: taskInput.onError ?? null,
      enqueuedAt: this.now(),
      sequence: this.sequence++,
    };

    const dedupeKey = this.taskDedupeKey(task);
    if (this.queuedTaskKeys.has(dedupeKey) || this.#hasCurrentActiveWorker(dedupeKey)) {
      this.metrics?.recordDuplicateGeneration();
      return false;
    }

    if (stage === TASK_STAGE.WORKER_DISPATCH) {
      if (priorityTier > PRIORITY_TIER.NEAR && this.workerQueue.length >= this.config.maxQueuedJobs) {
        return false;
      }
      this.queuedTaskKeys.add(dedupeKey);
      this.workerQueue.push(task);
      return true;
    }

    this.queuedTaskKeys.add(dedupeKey);
    this.mainThreadQueue.push(task);
    return true;
  }

  /**
   * Refresh queued task priorities from current cell priority map without rebuilding queues.
   */
  refreshPriorities(cellLookup) {
    if (typeof cellLookup !== 'function') return;
    const updateList = (heap) => {
      let changed = false;
      for (const task of heap.items) {
        const cell = cellLookup(task.cellKey);
        if (!cell || (task.priorityTier === cell.priorityTier && task.score === cell.score)) continue;
        task.priorityTier = cell.priorityTier;
        task.score = cell.score;
        changed = true;
      }
      if (changed) heap.rebuild();
    };
    updateList(this.workerQueue);
    updateList(this.mainThreadQueue);
  }

  /**
   * Cancel queued speculative tasks (PREDICTED / VISIBLE / BACKGROUND) under memory pressure.
   * Returns the set of affected cell keys so the coordinator can reset their state cleanly.
   */
  cancelSpeculativeQueued() {
    const cancelledKeys = new Set();
    const filterHeap = (heap) => {
      const kept = [];
      for (const task of heap.items) {
        if (task.priorityTier >= PRIORITY_TIER.PREDICTED && task.stage !== TASK_STAGE.EVICT) {
          this.queuedTaskKeys.delete(this.taskDedupeKey(task));
          task.abortController?.abort?.();
          task.onStale?.(task);
          this.metrics?.recordCancelledGeneration();
          cancelledKeys.add(task.cellKey);
        } else {
          kept.push(task);
        }
      }
      heap.items = kept;
      heap.rebuild();
    };
    filterHeap(this.workerQueue);
    filterHeap(this.mainThreadQueue);
    return cancelledKeys;
  }

  isTaskCurrent(task) {
    if (task.stage === TASK_STAGE.EVICT) return true;
    const currentGen = this.getCurrentGeneration(task.cellKey);
    return task.generation === currentGen;
  }

  /**
   * Dispatch worker tasks up to `workerConcurrency`, reserving slots for CRITICAL/NEAR
   * and honouring backpressure (`pauseSpeculativeWorkers`).
   */
  dispatchWorkers({ pauseSpeculativeWorkers = false } = {}) {
    if (this.paused) return 0;
    const maxConcurrency = Math.max(1, this.config.workerConcurrency);
    const reserved = Math.min(maxConcurrency - 1, Math.max(0, this.config.reservedCriticalWorkerSlots));
    let dispatched = 0;
    while (this.workerQueue.length > 0 && this.activeWorkers.size < maxConcurrency) {
      const task = this.workerQueue.peek();
      const dedupeKey = this.taskDedupeKey(task);
      if (!this.isTaskCurrent(task)) {
        this.workerQueue.pop();
        this.queuedTaskKeys.delete(dedupeKey);
        this.metrics?.recordStaleResultRejected();
        task.onStale?.(task);
        continue;
      }

      // Heap order guarantees that all remaining tasks are also speculative.
      // Prune stale entries without repeatedly removing/reinserting valid jobs.
      if (task.priorityTier > PRIORITY_TIER.NEAR
          && (pauseSpeculativeWorkers || this.activeWorkers.size >= maxConcurrency - reserved)) {
        this.#pruneStaleWorkers();
        break;
      }

      this.workerQueue.pop();
      this.queuedTaskKeys.delete(dedupeKey);
      const activeKey = `${dedupeKey}#${task.generation}`;
      this.activeWorkers.set(activeKey, task);
      const clearVersion = this.clearVersion;
      this.metrics?.recordWorkerQueueLatency(this.now() - task.enqueuedAt);
      dispatched += 1;

      Promise.resolve()
        .then(() => {
          if (clearVersion !== this.clearVersion || !this.isTaskCurrent(task) || task.abortController?.signal?.aborted) {
            this.metrics?.recordStaleResultRejected();
            task.onStale?.(task);
            return;
          }
          return task.run(task);
        })
        .catch((error) => {
          task.onError?.(error, task);
        })
        .finally(() => {
          this.activeWorkers.delete(activeKey);
        });
    }

    return dispatched;
  }

  #pruneStaleWorkers() {
    const items = this.workerQueue.items;
    let stale = null;
    let kept = 0;
    for (const task of items) {
      if (this.isTaskCurrent(task)) {
        items[kept++] = task;
      } else {
        (stale ??= []).push(task);
        this.queuedTaskKeys.delete(this.taskDedupeKey(task));
      }
    }
    if (!stale) return;
    items.length = kept;
    this.workerQueue.rebuild();
    for (const task of stale) {
      this.metrics?.recordStaleResultRejected();
      task.onStale?.(task);
    }
  }

  /**
   * Run one frame of the central scheduler:
   *  1. Dispatch worker tasks within concurrency + backpressure limits.
   *  2. Execute main-thread tasks (CPU activate, shader prepare, GPU upload, activate, evict)
   *     within the frame time budget and per-frame GPU commit cap.
   */
  update({
    isIdle = false,
    budgetMs = null,
    maxGpuCommits = null,
    pauseSpeculativeWorkers = false,
    cellLookup = null,
  } = {}) {
    if (this.paused) {
      return {
        dispatchedWorkers: 0,
        executedMainThread: 0,
        gpuCommits: 0,
        rejectedStale: 0,
        elapsedMs: 0,
      };
    }

    if (cellLookup) this.refreshPriorities(cellLookup);

    const effectiveBudgetMs = Number.isFinite(budgetMs)
      ? Math.max(0, budgetMs)
      : (isIdle ? this.config.idleMainThreadBudgetMs : this.config.mainThreadBudgetMs);
    const effectiveGpuLimit = Number.isFinite(maxGpuCommits)
      ? Math.max(0, maxGpuCommits)
      : (isIdle ? this.config.maxGpuCommitsIdle : this.config.maxGpuCommitsPerFrame);

    const dispatchedWorkers = this.dispatchWorkers({ pauseSpeculativeWorkers });

    const frameStart = this.now();
    const clearVersion = this.clearVersion;
    let executedMainThread = 0;
    let gpuCommits = 0;
    let rejectedStale = 0;
    const deferredGpu = [];

    while (this.mainThreadQueue.length > 0 && clearVersion === this.clearVersion) {
      const elapsed = this.now() - frameStart;
      if (elapsed >= effectiveBudgetMs) break;

      const task = this.mainThreadQueue.pop();
      const dedupeKey = this.taskDedupeKey(task);
      if (!this.isTaskCurrent(task)) {
        this.queuedTaskKeys.delete(dedupeKey);
        rejectedStale += 1;
        this.metrics?.recordStaleResultRejected();
        task.onStale?.(task);
        continue;
      }

      const isGpuCommit = task.stage === TASK_STAGE.GPU_UPLOAD;
      if (isGpuCommit && gpuCommits >= effectiveGpuLimit) {
        deferredGpu.push(task);
        continue;
      }

      this.queuedTaskKeys.delete(dedupeKey);
      try {
        task.run(task);
        executedMainThread += 1;
        if (isGpuCommit) gpuCommits += 1;
      } catch (error) {
        task.onError?.(error, task);
      }
    }

    for (const task of deferredGpu) {
      if (clearVersion === this.clearVersion) this.mainThreadQueue.push(task);
      else task.abortController?.abort?.();
    }

    const elapsedMs = this.now() - frameStart;
    if (executedMainThread > 0) {
      this.metrics?.recordFrameMainThread(elapsedMs, effectiveBudgetMs);
    }

    return {
      dispatchedWorkers,
      executedMainThread,
      gpuCommits,
      rejectedStale,
      elapsedMs,
    };
  }

  clear() {
    this.clearVersion += 1;
    for (const task of this.workerQueue.items) task.abortController?.abort?.();
    for (const task of this.mainThreadQueue.items) task.abortController?.abort?.();
    for (const task of this.activeWorkers.values()) task.abortController?.abort?.();
    this.workerQueue.clear();
    this.mainThreadQueue.clear();
    this.queuedTaskKeys.clear();
  }
}
