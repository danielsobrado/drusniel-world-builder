/**
 * Configuration defaults and validation for `worldPartition` in `editor.config.yaml`.
 */

import { DEFAULT_PREDICTION_CONFIG, PREDICTION_POLICY } from './CellPriority.js';
import { DEFAULT_RESIDENCY_BUDGET } from './ResidencyBudget.js';
import { DEFAULT_SCHEDULER_CONFIG } from './StreamingScheduler.js';

const VALID_POLICIES = new Set(Object.values(PREDICTION_POLICY));

export function resolveWorldPartitionConfig(rawConfig = null, worldConfig = null) {
  const world = worldConfig ?? {};
  const raw = rawConfig && typeof rawConfig === 'object' ? rawConfig : {};
  const res = raw.residency ?? {};
  const pred = raw.prediction ?? {};
  const sched = raw.scheduler ?? {};
  const mem = raw.memory ?? {};

  const safetyRadiusCells = res.safetyRadiusCells ?? world.loadRadius ?? 2;
  const retentionRadiusCells = Math.max(
    safetyRadiusCells,
    res.retentionRadiusCells ?? world.unloadRadius ?? 3,
  );

  return Object.freeze({
    enabled: raw.enabled !== false,
    residency: Object.freeze({
      safetyRadiusCells,
      retentionRadiusCells,
      retentionMs: res.retentionMs ?? DEFAULT_RESIDENCY_BUDGET.retentionMs,
      maxActiveCells: res.maxActiveCells ?? world.maxResidentChunks ?? DEFAULT_RESIDENCY_BUDGET.maxActiveCells,
      maxCpuReadyCells: res.maxCpuReadyCells ?? world.maxCpuChunks ?? DEFAULT_RESIDENCY_BUDGET.maxCpuReadyCells,
      cpuReadyHighWaterMark: res.cpuReadyHighWaterMark ?? DEFAULT_RESIDENCY_BUDGET.cpuReadyHighWaterMark,
      gpuCommitHighWaterMark: res.gpuCommitHighWaterMark ?? DEFAULT_RESIDENCY_BUDGET.gpuCommitHighWaterMark,
    }),
    prediction: Object.freeze({
      enabled: pred.enabled !== false,
      policy: VALID_POLICIES.has(pred.policy) ? pred.policy : DEFAULT_PREDICTION_CONFIG.policy,
      fixedLeadSeconds: pred.fixedLeadSeconds ?? world.prefetchSeconds ?? DEFAULT_PREDICTION_CONFIG.fixedLeadSeconds,
      minLookaheadSeconds: pred.minLookaheadSeconds ?? DEFAULT_PREDICTION_CONFIG.minLookaheadSeconds,
      maxLookaheadSeconds: pred.maxLookaheadSeconds ?? DEFAULT_PREDICTION_CONFIG.maxLookaheadSeconds,
      latencyPercentile: pred.latencyPercentile ?? DEFAULT_PREDICTION_CONFIG.latencyPercentile,
      safetyMarginSeconds: pred.safetyMarginSeconds ?? DEFAULT_PREDICTION_CONFIG.safetyMarginSeconds,
      accelerationMaxSeconds: pred.accelerationMaxSeconds ?? DEFAULT_PREDICTION_CONFIG.accelerationMaxSeconds,
      corridorHalfWidthCells: pred.corridorHalfWidthCells ?? DEFAULT_PREDICTION_CONFIG.corridorHalfWidthCells,
      maxCorridorSteps: pred.maxCorridorSteps ?? DEFAULT_PREDICTION_CONFIG.maxCorridorSteps,
      frustumHalfAngleCos: pred.frustumHalfAngleCos ?? DEFAULT_PREDICTION_CONFIG.frustumHalfAngleCos,
    }),
    scheduler: Object.freeze({
      mainThreadBudgetMs: sched.mainThreadBudgetMs ?? world.commitBudgetMs ?? DEFAULT_SCHEDULER_CONFIG.mainThreadBudgetMs,
      idleMainThreadBudgetMs: sched.idleMainThreadBudgetMs ?? DEFAULT_SCHEDULER_CONFIG.idleMainThreadBudgetMs,
      maxGpuCommitsPerFrame: sched.maxGpuCommitsPerFrame ?? world.maxCommitsPerFrame ?? DEFAULT_SCHEDULER_CONFIG.maxGpuCommitsPerFrame,
      maxGpuCommitsIdle: sched.maxGpuCommitsIdle ?? world.maxCommitsPerFrameIdle ?? DEFAULT_SCHEDULER_CONFIG.maxGpuCommitsIdle,
      workerConcurrency: sched.workerConcurrency ?? world.workerCount ?? DEFAULT_SCHEDULER_CONFIG.workerConcurrency,
      maxQueuedJobs: sched.maxQueuedJobs ?? DEFAULT_SCHEDULER_CONFIG.maxQueuedJobs,
      reservedCriticalWorkerSlots: sched.reservedCriticalWorkerSlots ?? DEFAULT_SCHEDULER_CONFIG.reservedCriticalWorkerSlots,
    }),
    memory: Object.freeze({
      softCpuMiB: mem.softCpuMiB ?? DEFAULT_RESIDENCY_BUDGET.softCpuMiB,
      hardCpuMiB: mem.hardCpuMiB ?? DEFAULT_RESIDENCY_BUDGET.hardCpuMiB,
      softGpuMiB: mem.softGpuMiB ?? DEFAULT_RESIDENCY_BUDGET.softGpuMiB,
      hardGpuMiB: mem.hardGpuMiB ?? DEFAULT_RESIDENCY_BUDGET.hardGpuMiB,
    }),
  });
}

export function validateWorldPartitionConfig(config) {
  if (!config || typeof config !== 'object') return;
  if (typeof config.enabled !== 'boolean') {
    throw new Error('Invalid editor configuration: worldPartition.enabled must be boolean.');
  }
  const { residency, prediction, scheduler, memory } = config;
  if (!Number.isInteger(residency.safetyRadiusCells) || residency.safetyRadiusCells < 0) {
    throw new Error('Invalid editor configuration: worldPartition.residency.safetyRadiusCells must be a non-negative integer.');
  }
  if (!Number.isInteger(residency.retentionRadiusCells) || residency.retentionRadiusCells < residency.safetyRadiusCells) {
    throw new Error('Invalid editor configuration: worldPartition.residency.retentionRadiusCells must be >= safetyRadiusCells.');
  }
  if (!Number.isFinite(residency.retentionMs) || residency.retentionMs < 0) {
    throw new Error('Invalid editor configuration: worldPartition.residency.retentionMs must be non-negative.');
  }
  if (!Number.isInteger(residency.maxActiveCells) || residency.maxActiveCells < 1) {
    throw new Error('Invalid editor configuration: worldPartition.residency.maxActiveCells must be a positive integer.');
  }
  if (!Number.isInteger(residency.maxCpuReadyCells) || residency.maxCpuReadyCells < residency.maxActiveCells) {
    throw new Error('Invalid editor configuration: worldPartition.residency.maxCpuReadyCells must be >= maxActiveCells.');
  }
  if (!VALID_POLICIES.has(prediction.policy)) {
    throw new Error(`Invalid editor configuration: worldPartition.prediction.policy must be one of ${[...VALID_POLICIES].join(', ')}.`);
  }
  if (!Number.isFinite(prediction.minLookaheadSeconds) || prediction.minLookaheadSeconds < 0
      || !Number.isFinite(prediction.maxLookaheadSeconds) || prediction.maxLookaheadSeconds < prediction.minLookaheadSeconds) {
    throw new Error('Invalid editor configuration: worldPartition.prediction lookahead bounds are invalid.');
  }
  if (!Number.isFinite(scheduler.mainThreadBudgetMs) || scheduler.mainThreadBudgetMs <= 0
      || !Number.isFinite(scheduler.idleMainThreadBudgetMs) || scheduler.idleMainThreadBudgetMs < scheduler.mainThreadBudgetMs) {
    throw new Error('Invalid editor configuration: worldPartition.scheduler frame budgets are invalid.');
  }
  if (!Number.isInteger(scheduler.workerConcurrency) || scheduler.workerConcurrency < 1) {
    throw new Error('Invalid editor configuration: worldPartition.scheduler.workerConcurrency must be a positive integer.');
  }
  if (!Number.isFinite(memory.softCpuMiB) || memory.softCpuMiB <= 0
      || !Number.isFinite(memory.hardCpuMiB) || memory.hardCpuMiB < memory.softCpuMiB) {
    throw new Error('Invalid editor configuration: worldPartition.memory CPU limits are invalid.');
  }
}
