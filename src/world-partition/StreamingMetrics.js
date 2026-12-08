/**
 * Streaming telemetry, rolling latency percentiles (p50/p95/p99),
 * prefetch precision/recall, churn tracking, and PerfCounters integration.
 */

import { PerfCounters } from '../editor/performance/qa/PerfCounters.js';

const DEFAULT_WINDOW_SIZE = 128;

class RollingWindow {
  constructor(capacity = DEFAULT_WINDOW_SIZE) {
    this.capacity = Math.max(8, capacity);
    this.values = new Float64Array(this.capacity);
    this.count = 0;
    this.cursor = 0;
    this.sortedCache = null;
  }

  push(value) {
    if (!Number.isFinite(value) || value < 0) return;
    this.values[this.cursor] = value;
    this.cursor = (this.cursor + 1) % this.capacity;
    if (this.count < this.capacity) this.count += 1;
    this.sortedCache = null;
  }

  #sorted() {
    if (this.sortedCache === null) {
      this.sortedCache = Array.from(this.values.subarray(0, this.count)).sort((a, b) => a - b);
    }
    return this.sortedCache;
  }

  percentile(p) {
    if (this.count === 0) return 0;
    const slice = this.#sorted();
    const index = Math.min(slice.length - 1, Math.max(0, Math.ceil(slice.length * p) - 1));
    return slice[index];
  }

  summary() {
    if (this.count === 0) return { count: 0, p50: 0, p95: 0, p99: 0 };
    const slice = this.#sorted();
    const at = (p) => slice[Math.min(slice.length - 1, Math.max(0, Math.ceil(slice.length * p) - 1))];
    return {
      count: this.count,
      p50: at(0.5),
      p95: at(0.95),
      p99: at(0.99),
    };
  }

  clear() {
    this.count = 0;
    this.cursor = 0;
    this.sortedCache = null;
  }
}

export class StreamingMetrics {
  constructor({ windowSize = DEFAULT_WINDOW_SIZE, churnWindowMs = 5000 } = {}) {
    this.requestToCpuMs = new RollingWindow(windowSize);
    this.requestToGpuMs = new RollingWindow(windowSize);
    this.requestToActiveMs = new RollingWindow(windowSize);
    this.shaderPrepareMs = new RollingWindow(windowSize);
    this.workerQueueLatencyMs = new RollingWindow(windowSize);
    this.mainThreadStreamingMs = new RollingWindow(windowSize);
    this.churnWindowMs = churnWindowMs;

    this.evictedTimestamps = new Map(); // cellKey -> evictedAt ms
    this.recentWasteByKey = new Map(); // cellKey -> waste score (decays)

    this.resetCounters();
  }

  resetCounters() {
    this.prefetchedTotal = 0;
    this.prefetchedNeeded = 0;
    this.demandedTotal = 0;
    this.readyBeforeDemand = 0;

    this.visibleHoleCount = 0;
    this.lateCellCount = 0;
    this.cancelledGenerationCount = 0;
    this.wastedGpuUploadCount = 0;
    this.evictionReloadChurn = 0;
    this.staleResultRejectedCount = 0;
    this.duplicateGenerationCount = 0;
    this.mainThreadBudgetOverruns = 0;
    this.measuredFrames = 0;

    this.lastLookaheadSeconds = 0;
    this.lastActiveCells = 0;
    this.lastRetainedCells = 0;
    this.lastGeneratingCells = 0;
    this.lastCpuResidentBytes = 0;
    this.lastGpuResidentBytes = 0;
    this.lastWorkerUtilisation = 0;
  }

  recordRequestToCpu(ms) {
    this.requestToCpuMs.push(ms);
  }

  recordRequestToGpu(ms) {
    this.requestToGpuMs.push(ms);
  }

  recordRequestToActive(ms) {
    this.requestToActiveMs.push(ms);
  }

  recordShaderPrepare(ms) {
    this.shaderPrepareMs.push(ms);
  }

  recordWorkerQueueLatency(ms) {
    this.workerQueueLatencyMs.push(ms);
  }

  recordFrameMainThread(ms, budgetMs) {
    this.measuredFrames += 1;
    this.mainThreadStreamingMs.push(ms);
    if (Number.isFinite(budgetMs) && ms > budgetMs) {
      this.mainThreadBudgetOverruns += 1;
    }
  }

  recordPrefetched(cell) {
    if (cell.wasPrefetched) return;
    cell.wasPrefetched = true;
    this.prefetchedTotal += 1;
  }

  recordCellDemanded(cell, readyNow) {
    if (cell.becameDemanded) return;
    cell.becameDemanded = true;
    this.demandedTotal += 1;
    // Decay prior waste penalty once a cell proves useful.
    const prevWaste = this.recentWasteByKey.get(cell.key);
    if (prevWaste !== undefined) {
      if (prevWaste <= 1) this.recentWasteByKey.delete(cell.key);
      else this.recentWasteByKey.set(cell.key, prevWaste - 1);
    }
    if (cell.wasPrefetched) {
      this.prefetchedNeeded += 1;
    }
    if (readyNow) {
      cell.readyBeforeDemand = true;
      this.readyBeforeDemand += 1;
    } else {
      this.lateCellCount += 1;
    }
  }

  recordCellEvicted(cell, now = performance.now()) {
    this.evictedTimestamps.set(cell.key, now);
    if (cell.wasPrefetched && !cell.becameDemanded) {
      const prev = this.recentWasteByKey.get(cell.key) ?? 0;
      this.recentWasteByKey.set(cell.key, Math.min(5, prev + 1));
      if (cell.gpuReadyAt !== null) {
        this.wastedGpuUploadCount += 1;
      }
    }
    // Bound map sizes
    if (this.evictedTimestamps.size > 512) {
      const oldest = this.evictedTimestamps.keys().next().value;
      this.evictedTimestamps.delete(oldest);
    }
    if (this.recentWasteByKey.size > 512) {
      const oldest = this.recentWasteByKey.keys().next().value;
      this.recentWasteByKey.delete(oldest);
    }
  }

  recordCellRequested(cellKey, now = performance.now()) {
    const evictedAt = this.evictedTimestamps.get(cellKey);
    if (evictedAt !== undefined && now - evictedAt <= this.churnWindowMs) {
      this.evictionReloadChurn += 1;
    }
  }

  recordVisibleHole() {
    this.visibleHoleCount += 1;
  }

  recordCancelledGeneration() {
    this.cancelledGenerationCount += 1;
  }

  recordStaleResultRejected() {
    this.staleResultRejectedCount += 1;
  }

  recordDuplicateGeneration() {
    this.duplicateGenerationCount += 1;
  }

  /**
   * Rolling p95 `request -> GPU_READY` latency in seconds (falls back to CPU_READY if GPU has no samples yet).
   */
  getP95ReadinessSeconds() {
    const gpuP95 = this.requestToGpuMs.count > 0
      ? this.requestToGpuMs.percentile(0.95)
      : this.requestToCpuMs.percentile(0.95);
    return gpuP95 > 0 ? gpuP95 / 1000 : null;
  }

  get prefetchPrecision() {
    return this.prefetchedTotal > 0 ? this.prefetchedNeeded / this.prefetchedTotal : 1;
  }

  get prefetchRecall() {
    return this.demandedTotal > 0 ? this.readyBeforeDemand / this.demandedTotal : 1;
  }

  publishToPerfCounters(budgetStatus = null, lookaheadSeconds = this.lastLookaheadSeconds, workerUtilisation = this.lastWorkerUtilisation) {
    this.lastLookaheadSeconds = lookaheadSeconds;
    this.lastWorkerUtilisation = workerUtilisation;
    if (budgetStatus) {
      this.lastActiveCells = budgetStatus.activeCells;
      this.lastRetainedCells = budgetStatus.retainedCells;
      this.lastGeneratingCells = budgetStatus.generatingCells;
      this.lastCpuResidentBytes = budgetStatus.cpuBytes;
      this.lastGpuResidentBytes = budgetStatus.gpuBytes;
    }

    PerfCounters.set('wpActiveCells', this.lastActiveCells);
    PerfCounters.set('wpRetainedCells', this.lastRetainedCells);
    PerfCounters.set('wpGeneratingCells', this.lastGeneratingCells);
    PerfCounters.set('wpCpuResidentBytes', this.lastCpuResidentBytes);
    PerfCounters.set('wpGpuResidentBytes', this.lastGpuResidentBytes);
    PerfCounters.set('wpLookaheadSeconds', lookaheadSeconds);
    PerfCounters.set('wpPrefetchPrecision', this.prefetchPrecision);
    PerfCounters.set('wpPrefetchRecall', this.prefetchRecall);
    PerfCounters.set('wpLateCellCount', this.lateCellCount);
    PerfCounters.set('wpVisibleHoleCount', this.visibleHoleCount);
    PerfCounters.set('wpStaleResultRejected', this.staleResultRejectedCount);
    PerfCounters.set('wpEvictionReloadChurn', this.evictionReloadChurn);
    PerfCounters.set('wpCancelledGenerations', this.cancelledGenerationCount);
    PerfCounters.set('wpReadinessP95Ms', this.requestToGpuMs.percentile(0.95));
  }

  getSnapshot() {
    return {
      requestToCpuMs: this.requestToCpuMs.summary(),
      requestToGpuMs: this.requestToGpuMs.summary(),
      requestToActiveMs: this.requestToActiveMs.summary(),
      shaderPrepareMs: this.shaderPrepareMs.summary(),
      workerQueueLatencyMs: this.workerQueueLatencyMs.summary(),
      mainThreadStreamingMs: this.mainThreadStreamingMs.summary(),
      predictionLeadSeconds: this.lastLookaheadSeconds,
      prefetchPrecision: this.prefetchPrecision,
      prefetchRecall: this.prefetchRecall,
      prefetchedTotal: this.prefetchedTotal,
      prefetchedNeeded: this.prefetchedNeeded,
      demandedTotal: this.demandedTotal,
      readyBeforeDemand: this.readyBeforeDemand,
      visibleHoleCount: this.visibleHoleCount,
      lateCellCount: this.lateCellCount,
      cancelledGenerationCount: this.cancelledGenerationCount,
      wastedGpuUploadCount: this.wastedGpuUploadCount,
      evictionReloadChurn: this.evictionReloadChurn,
      staleResultRejectedCount: this.staleResultRejectedCount,
      duplicateGenerationCount: this.duplicateGenerationCount,
      mainThreadBudgetOverruns: this.mainThreadBudgetOverruns,
      measuredFrames: this.measuredFrames,
      activeCells: this.lastActiveCells,
      retainedCells: this.lastRetainedCells,
      generatingCells: this.lastGeneratingCells,
      cpuResidentBytes: this.lastCpuResidentBytes,
      gpuEstimatedResidentBytes: this.lastGpuResidentBytes,
      workerUtilisation: this.lastWorkerUtilisation,
    };
  }

  reset() {
    this.requestToCpuMs.clear();
    this.requestToGpuMs.clear();
    this.requestToActiveMs.clear();
    this.shaderPrepareMs.clear();
    this.workerQueueLatencyMs.clear();
    this.mainThreadStreamingMs.clear();
    this.evictedTimestamps.clear();
    this.recentWasteByKey.clear();
    this.resetCounters();
  }
}
