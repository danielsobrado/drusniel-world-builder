/**
 * WorldPartitionManager — the single authoritative residency coordinator for Drusniel.
 *
 * Responsibilities:
 *  - Owns canonical WorldCell records and their lifecycle state machine:
 *    UNLOADED -> REQUESTED -> GENERATING_LOADING -> CPU_READY -> GPU_READY -> ACTIVE -> RETAINED -> EVICTING -> UNLOADED (+ FAILED)
 *  - Evaluates multi-source desired residency sets (SafetyRing ∪ MotionCorridor ∪ VisibilitySet ∪ ExplicitSources)
 *  - Submits all provider work (terrain, vegetation, settlements, objects, shaders, GPU uploads, evictions)
 *    to the single central StreamingScheduler
 *  - Enforces retention hysteresis, memory pressure backpressure, atomic HLOD proxy handoffs,
 *    and Page Visibility suspension/recovery
 *  - Keeps authoritative world simulation state completely independent of visual cell residency
 */

import {
  CELL_STATE,
  CellRecord,
  partitionCellKey,
  worldToPartitionCell,
} from './CellRecord.js';
import {
  PRIORITY_TIER,
  computeDesiredResidency,
} from './CellPriority.js';
import {
  STREAMING_SOURCE_TYPE,
  StreamingSourceTracker,
} from './StreamingSourceTracker.js';
import { ResidencyBudget } from './ResidencyBudget.js';
import { StreamingMetrics } from './StreamingMetrics.js';
import { StreamingScheduler, TASK_STAGE } from './StreamingScheduler.js';
import { ResourceRefCache } from './ResourceRefCache.js';
import { AuthoritativeEntityIndex } from './CellManifest.js';
import { resolveWorldPartitionConfig } from './WorldPartitionConfig.js';

function pressureChanged(previous, current) {
  return !previous || previous.pauseSpeculativeWorkers !== current.pauseSpeculativeWorkers
    || previous.cancelSpeculativeWork !== current.cancelSpeculativeWork
    || previous.mustEvictRetained !== current.mustEvictRetained
    || previous.rendererPressure?.active !== current.rendererPressure?.active;
}

export class WorldPartitionManager {
  constructor({
    cellSizeMeters = 128,
    invertZ = true,
    config = null,
    worldConfig = null,
    now = () => performance.now(),
    hlodCoordinator = null,
  } = {}) {
    this.cellSizeMeters = cellSizeMeters;
    this.invertZ = invertZ;
    this.now = now;
    this.config = resolveWorldPartitionConfig(config, worldConfig);
    this.hlodCoordinator = hlodCoordinator;

    this.sources = new StreamingSourceTracker();
    this.metrics = new StreamingMetrics();
    this.resourceCache = new ResourceRefCache({
      maxCacheBytes: this.config.memory.softCpuMiB * 1024 * 1024 * 0.5,
      now,
    });
    this.entityIndex = new AuthoritativeEntityIndex();
    this.budget = new ResidencyBudget({
      ...this.config.residency,
      ...this.config.memory,
    });

    this.cells = new Map(); // cellKey -> CellRecord
    this.manifests = new Map(); // cellKey -> CellManifest
    this.providers = new Map(); // providerId -> CellProvider
    this.activeContentLayers = new Set(['base']);
    this.teleportWaiters = new Map(); // sourceId -> { requiredKeys, resolve, reject }
    this.listeners = new Set();
    this.hidden = false;
    this.disposed = false;
    this.lastDesired = null;
    this.lastBudgetStatus = null;
    this.lastEvalSignature = null;
    this.nextScheduledEvalAt = Number.POSITIVE_INFINITY;
    this.fastPathSkips = 0;
    this.teleportCounter = 0;
    this.generationSequence = 0;

    this.scheduler = new StreamingScheduler({
      config: this.config.scheduler,
      getCurrentGeneration: (key) => this.cells.get(key)?.generation ?? 0,
      metrics: this.metrics,
      now,
    });
  }

  registerProvider(provider) {
    if (!provider || typeof provider.id !== 'string' || !provider.id) {
      throw new Error('WorldPartition provider requires a non-empty string id.');
    }
    this.providers.set(provider.id, provider);
    provider.onAttach?.(this);
    this.invalidateEvaluation();
    return () => this.unregisterProvider(provider.id);
  }

  unregisterProvider(providerId) {
    const provider = this.providers.get(providerId);
    if (!provider) return false;
    this.providers.delete(providerId);
    provider.onDetach?.(this);
    this.invalidateEvaluation();
    return true;
  }

  invalidateEvaluation() {
    this.lastEvalSignature = null;
  }

  registerCellManifest(manifest) {
    if (!manifest?.cellKey) throw new Error('CellManifest requires a valid cellKey.');
    this.manifests.set(manifest.cellKey, manifest);
    this.invalidateEvaluation();
  }

  enableContentLayer(layer) {
    if (typeof layer !== 'string' || !layer) return false;
    if (this.activeContentLayers.has(layer)) return false;
    this.activeContentLayers.add(layer);
    this.invalidateEvaluation();
    return true;
  }

  disableContentLayer(layer) {
    if (typeof layer !== 'string' || !layer) return false;
    const removed = this.activeContentLayers.delete(layer);
    if (removed) this.invalidateEvaluation();
    return removed;
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(event) {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        console.error('WorldPartition listener failed.', error);
      }
    }
  }

  upsertSource(descriptor, now = this.now()) {
    return this.sources.upsert(descriptor, now);
  }

  removeSource(id) {
    const waiter = this.teleportWaiters.get(id);
    if (waiter) {
      this.teleportWaiters.delete(id);
      waiter.resolve({ cancelled: true, sourceId: id });
    }
    return this.sources.remove(id);
  }

  /**
   * Create a temporary high-priority teleport destination source (Unreal-style).
   * Returns `{ sourceId, requiredKeys, waitForReady(), release() }`.
   */
  createTeleportSource(worldPosition, {
    safetyRadius = 1,
    ttlMs = 15000,
    now = this.now(),
  } = {}) {
    const sourceId = `teleport:${++this.teleportCounter}`;
    this.sources.upsert({
      id: sourceId,
      type: STREAMING_SOURCE_TYPE.TELEPORT,
      worldPosition,
      velocity: { x: 0, z: 0 },
      safetyRadius,
      activationRadius: safetyRadius,
      priority: 3.0,
      expiresAt: now + ttlMs,
    }, now);

    const center = worldToPartitionCell(worldPosition.x, worldPosition.z, this.cellSizeMeters, { invertZ: this.invertZ });
    const requiredKeys = [];
    for (let dz = -safetyRadius; dz <= safetyRadius; dz += 1) {
      for (let dx = -safetyRadius; dx <= safetyRadius; dx += 1) {
        requiredKeys.push(partitionCellKey(center.cx + dx, center.cz + dz));
      }
    }

    let pending;
    const waitForReady = () => {
      if (this.disposed || !this.sources.has(sourceId)) {
        return Promise.resolve({ cancelled: true, sourceId });
      }
      if (pending) return pending;
      if (this.areCellsReady(requiredKeys)) {
        return Promise.resolve({ cancelled: false, sourceId, requiredKeys });
      }
      pending = new Promise(resolve => {
        this.teleportWaiters.set(sourceId, { requiredKeys, resolve });
      });
      return pending;
    };

    return {
      sourceId,
      requiredKeys,
      waitForReady,
      release: () => this.removeSource(sourceId),
    };
  }

  areCellsReady(keys, { requireVerified = false } = {}) {
    for (const key of keys) {
      const cell = this.cells.get(key);
      if (!cell || (cell.state !== CELL_STATE.ACTIVE && cell.state !== CELL_STATE.GPU_READY)
          || !this.#providersRenderReady(cell)
          || (requireVerified && !this.getCellRenderReadiness(key)?.verified)) {
        return false;
      }
    }
    return true;
  }

  getCellRenderReadiness(key) {
    const cell = this.cells.get(key);
    if (!cell) return null;
    const providers = {};
    for (const provider of this.providers.values()) {
      const slice = cell.providers.get(provider.id);
      providers[provider.id] = provider.getRenderReadiness?.(cell, slice?.payload, { diagnostic: true }) ?? {
        ready: null, reason: 'provider-renderer-unverified',
      };
    }
    return { state: cell.state, providers,
      verified: Object.values(providers).every(status => status.ready === true) };
  }

  #providersRenderReady(cell) {
    for (const provider of this.providers.values()) {
      const evidence = provider.getRenderReadiness?.(cell, cell.providers.get(provider.id)?.payload);
      if (evidence?.ready === false && evidence.blocking !== false) return false;
    }
    return true;
  }

  #scheduleReadyCells() {
    for (const cell of this.cells.values()) {
      if (!this.lastDesired?.byKey.has(cell.key)) continue;
      if (cell.state === CELL_STATE.CPU_READY && this.#providersRenderReady(cell)
          && !this.scheduler.hasPendingTask(TASK_STAGE.GPU_UPLOAD, 'core', cell.key)) {
        this.#scheduleGpuReady(cell);
      } else if (cell.state === CELL_STATE.GPU_READY && this.#providersRenderReady(cell)
          && !this.scheduler.hasPendingTask(TASK_STAGE.ACTIVATE, 'core', cell.key)) {
        this.#scheduleActivate(cell);
      } else if (cell.state === CELL_STATE.RETAINED && this.#providersRenderReady(cell)) {
        cell.transition(CELL_STATE.ACTIVE, this.now());
        this.#notifyProvidersActivate(cell);
        this.hlodCoordinator?.onCellActivated?.(cell);
      }
    }
  }

  /**
   * Handle Page Visibility changes: suspend speculative streaming & GPU prep when hidden,
   * and reset motion history on restore so tab-away pauses never generate giant prefetch vectors.
   */
  setDocumentHidden(hidden, now = this.now()) {
    const next = Boolean(hidden);
    if (next === this.hidden) return;
    this.hidden = next;
    this.scheduler.setPaused(next);
    if (!next) {
      this.sources.resetMotionHistory(now);
    }
  }

  getOrCreateCell(cx, cz) {
    const key = partitionCellKey(cx, cz);
    let cell = this.cells.get(key);
    if (!cell) {
      cell = new CellRecord(cx, cz, this.cellSizeMeters, { invertZ: this.invertZ });
      this.cells.set(key, cell);
    }
    return cell;
  }

  getCell(cx, cz) {
    return this.cells.get(partitionCellKey(cx, cz)) ?? null;
  }

  /**
   * Main per-frame update:
   *  1. Prune expired sources & compute desired residency set.
   *  2. Evaluate memory/residency backpressure.
   *  3. Request/reactivate desired cells, retain/evict undesired cells.
   *  4. Tick the central StreamingScheduler within the frame budget.
   *  5. Resolve teleport waiters & publish telemetry.
   */
  update({
    now = this.now(),
    budgetMs = null,
    maxGpuCommits = null,
    isIdle = false,
  } = {}) {
    if (this.disposed) return null;
    if (this.hidden) {
      return {
        paused: true,
        desiredCount: 0,
        scheduler: { dispatchedWorkers: 0, executedMainThread: 0, gpuCommits: 0, rejectedStale: 0, elapsedMs: 0 },
      };
    }

    const activeSources = this.sources.list(now);
    const p95Seconds = this.metrics.getP95ReadinessSeconds();

    // Fast path: when sources stay in the same cell/corridor and no retention/retry/expiry
    // timer is due, skip rebuilding the desired residency set and only tick pending scheduler work.
    const evalSignature = this.#computeEvaluationSignature(activeSources, p95Seconds);
    const hasPendingTimers = now >= this.nextScheduledEvalAt;
    const currentBudget = this.#evaluateBudget();
    if (this.lastDesired !== null && evalSignature === this.lastEvalSignature && !hasPendingTimers
        && !pressureChanged(this.lastBudgetStatus, currentBudget)) {
      this.lastBudgetStatus = currentBudget;
      this.fastPathSkips += 1;
      this.#scheduleReadyCells();
      const hasSchedulerWork = this.scheduler.workerQueuedCount > 0 || this.scheduler.mainThreadQueuedCount > 0;
      const schedulerResult = hasSchedulerWork
        ? this.scheduler.update({
          isIdle,
          budgetMs,
          maxGpuCommits,
          pauseSpeculativeWorkers: this.lastBudgetStatus?.pauseSpeculativeWorkers ?? false,
          cellLookup: (key) => this.cells.get(key) ?? null,
        })
        : { dispatchedWorkers: 0, executedMainThread: 0, gpuCommits: 0, rejectedStale: 0, elapsedMs: 0 };
      this.#resolveTeleportWaiters();
      this.resourceCache.evictUnused();
      const postBudget = this.#evaluateBudget();
      if (pressureChanged(currentBudget, postBudget)) this.invalidateEvaluation();
      this.lastBudgetStatus = postBudget;
      this.metrics.publishToPerfCounters(postBudget, this.lastDesired.lookaheadSeconds, this.scheduler.workerUtilisation);
      return {
        paused: false,
        fastPath: true,
        lookaheadSeconds: this.lastDesired.lookaheadSeconds,
        desiredCount: this.lastDesired.candidates.length,
        budget: this.lastBudgetStatus,
        scheduler: schedulerResult,
      };
    }
    this.lastEvalSignature = evalSignature;

    const desired = computeDesiredResidency({
      sources: activeSources,
      cellSizeMeters: this.cellSizeMeters,
      safetyRadiusCells: this.config.residency.safetyRadiusCells,
      retentionRadiusCells: this.config.residency.retentionRadiusCells,
      p95ReadinessSeconds: p95Seconds,
      predictionConfig: this.config.prediction,
      invertZ: this.invertZ,
      recentWasteByKey: this.metrics.recentWasteByKey,
    });
    // Filter out cells whose manifest has no active content layer.
    if (this.manifests.size > 0) {
      const filtered = [];
      for (const candidate of desired.candidates) {
        const manifest = this.manifests.get(candidate.key);
        if (manifest && !manifest.hasAnyActiveLayer(this.activeContentLayers)) {
          desired.byKey.delete(candidate.key);
          continue;
        }
        filtered.push(candidate);
      }
      desired.candidates = filtered;
    }
    this.lastDesired = desired;

    const budgetStatus = currentBudget;
    this.lastBudgetStatus = budgetStatus;

    if (budgetStatus.cancelSpeculativeWork) {
      const cancelledKeys = this.scheduler.cancelSpeculativeQueued();
      for (const key of cancelledKeys) {
        const cell = this.cells.get(key);
        if (cell && cell.state !== CELL_STATE.ACTIVE && cell.state !== CELL_STATE.RETAINED && cell.state !== CELL_STATE.UNLOADED) {
          this.#evictCell(cell, now);
        }
      }
    }

    // Enforce retention & eviction for cells outside the desired set
    this.#reconcileUndesiredCells(desired.byKey, activeSources, budgetStatus, now);

    // If over hard memory or active-cell cap, evict oldest/farthest RETAINED cells first
    if (budgetStatus.mustEvictRetained) {
      this.#evictRetainedUnderPressure(desired.byKey, now);
    }

    // Process desired cells in strict priority order
    for (const candidate of desired.candidates) {
      const existing = this.cells.get(candidate.key);
      if (!existing && !this.budget.canDispatchTier(candidate.tier, budgetStatus)) continue;
      const cell = existing ?? this.getOrCreateCell(candidate.cx, candidate.cz);
      cell.priorityTier = candidate.tier;
      cell.score = candidate.score;

      const isDemanded = candidate.tier <= PRIORITY_TIER.NEAR;
      const isPrefetch = candidate.tier === PRIORITY_TIER.PREDICTED
        || candidate.tier === PRIORITY_TIER.VISIBLE
        || candidate.tier === PRIORITY_TIER.BACKGROUND;

      if (isDemanded) {
        cell.lastDemandedAt = now;
        const readyNow = (cell.state === CELL_STATE.ACTIVE
          || cell.state === CELL_STATE.GPU_READY
          || cell.state === CELL_STATE.RETAINED) && this.#providersRenderReady(cell);
        this.metrics.recordCellDemanded(cell, readyNow);
        if (candidate.tier === PRIORITY_TIER.CRITICAL && !readyNow && cell.proxyVisible === false) {
          this.metrics.recordVisibleHole();
        }
      }

      if (cell.state === CELL_STATE.RETAINED) {
        if (this.#providersRenderReady(cell)) {
          cell.transition(CELL_STATE.ACTIVE, now);
          this.#notifyProvidersActivate(cell);
          this.hlodCoordinator?.onCellActivated?.(cell);
        }
        continue;
      }

      if (cell.state === CELL_STATE.GPU_READY) {
        if (!this.scheduler.hasPendingTask(TASK_STAGE.ACTIVATE, 'core', cell.key)) {
          this.#scheduleActivate(cell);
        }
        continue;
      }

      if (cell.state === CELL_STATE.FAILED) {
        if (cell.canRetry(now) && this.budget.canDispatchTier(candidate.tier, budgetStatus)) {
          this.#requestCell(cell, now);
        }
        continue;
      }

      if (cell.state === CELL_STATE.UNLOADED) {
        if (this.budget.canDispatchTier(candidate.tier, budgetStatus)) {
          if (isPrefetch) this.metrics.recordPrefetched(cell);
          this.#requestCell(cell, now);
        } else {
          this.cells.delete(cell.key);
        }
      }
    }

    // Recheck renderer-owned resources once per update, never spin inside the scheduler.
    this.#scheduleReadyCells();
    // Run central frame-budgeted scheduler
    const schedulerResult = this.scheduler.update({
      isIdle,
      budgetMs,
      maxGpuCommits,
      pauseSpeculativeWorkers: budgetStatus.pauseSpeculativeWorkers,
      cellLookup: (key) => this.cells.get(key) ?? null,
    });

    // Check teleport readiness waiters
    this.#resolveTeleportWaiters();

    // Update metrics & PerfCounters
    this.resourceCache.evictUnused();
    const postBudget = this.#evaluateBudget();
    if (pressureChanged(budgetStatus, postBudget)) this.invalidateEvaluation();
    this.lastBudgetStatus = postBudget;
    this.nextScheduledEvalAt = this.#computeNextScheduledEvalAt(activeSources);
    this.metrics.publishToPerfCounters(postBudget, desired.lookaheadSeconds, this.scheduler.workerUtilisation);

    return {
      paused: false,
      fastPath: false,
      lookaheadSeconds: desired.lookaheadSeconds,
      desiredCount: desired.candidates.length,
      budget: postBudget,
      scheduler: schedulerResult,
    };
  }

  #computeEvaluationSignature(activeSources, p95Seconds) {
    const parts = [p95Seconds !== null ? Math.round(p95Seconds * 20) : -1];
    for (const src of activeSources) {
      const cell = worldToPartitionCell(
        src.worldPosition.x,
        src.worldPosition.z,
        this.cellSizeMeters,
        { invertZ: this.invertZ },
      );
      const vx = Math.round((src.velocity?.x ?? 0) * 2);
      const vz = Math.round((src.velocity?.z ?? 0) * 2);
      const fx = Math.round((src.forward?.x ?? 0) * 4);
      const fz = Math.round((src.forward?.z ?? -1) * 4);
      parts.push(`${src.id}:${src.type}:${cell.cx},${cell.cz}:${vx},${vz}:${fx},${fz}:${src.safetyRadius}:${src.visibilityRadius}:${src.waypoints?.length ?? 0}`);
    }
    return parts.join('|');
  }

  #computeNextScheduledEvalAt(activeSources) {
    let nextAt = Number.POSITIVE_INFINITY;
    const retentionMs = this.config.residency.retentionMs;
    for (const src of activeSources) {
      if (src.expiresAt !== null && src.expiresAt < nextAt) {
        nextAt = src.expiresAt;
      }
    }
    for (const cell of this.cells.values()) {
      if (cell.state === CELL_STATE.RETAINED && cell.retainedAt !== null) {
        const exp = cell.retainedAt + retentionMs;
        if (exp < nextAt) nextAt = exp;
      } else if (cell.state === CELL_STATE.FAILED && cell.nextRetryAt !== null) {
        if (cell.nextRetryAt < nextAt) nextAt = cell.nextRetryAt;
      }
    }
    return nextAt;
  }

  #requestCell(cell, now) {
    this.metrics.recordCellRequested(cell.key, now);
    cell.transition(CELL_STATE.REQUESTED, now);
    cell.generation = ++this.generationSequence;
    const generation = cell.generation;

    if (this.providers.size === 0) {
      // No external providers registered: run lightweight self-contained lifecycle for tests/standalone use.
      const accepted = this.scheduler.enqueue({
        cellKey: cell.key,
        providerId: 'core',
        generation,
        stage: TASK_STAGE.WORKER_DISPATCH,
        priorityTier: cell.priorityTier,
        score: cell.score,
        abortController: cell.abortController,
        run: () => {
          if (!cell.isGenerationCurrent(generation)) {
            this.metrics.recordStaleResultRejected();
            return;
          }
          cell.transition(CELL_STATE.GENERATING_LOADING, this.now());
          this.#markCellCpuReady(cell, generation, { providerId: 'core', payload: null, cpuBytes: 0, gpuBytes: 0 });
        },
        onError: (err) => this.#handleCellFailure(cell, generation, err),
      });
      if (!accepted) {
        this.#evictCell(cell, now);
      }
      return;
    }

    // Dispatch load/generate work for each registered provider through the central scheduler
    let allAccepted = true;
    for (const provider of this.providers.values()) {
      cell.providers.set(provider.id, {
        state: CELL_STATE.REQUESTED,
        generation,
        payload: null,
        cpuBytes: 0,
        gpuBytes: 0,
      });

      const accepted = this.scheduler.enqueue({
        cellKey: cell.key,
        providerId: provider.id,
        generation,
        stage: TASK_STAGE.WORKER_DISPATCH,
        priorityTier: cell.priorityTier,
        score: cell.score,
        abortController: cell.abortController,
        run: async () => {
          if (!cell.isGenerationCurrent(generation) || this.disposed) {
            this.metrics.recordStaleResultRejected();
            return;
          }
          if (cell.state === CELL_STATE.REQUESTED) {
            cell.transition(CELL_STATE.GENERATING_LOADING, this.now());
          }
          const slice = cell.providers.get(provider.id);
          if (slice) slice.state = CELL_STATE.GENERATING_LOADING;

          const result = await provider.loadCell(cell, {
            generation,
            signal: cell.abortController?.signal ?? null,
          });

          if (!cell.isGenerationCurrent(generation) || this.disposed) {
            provider.disposeStalePayload?.(result);
            this.metrics.recordStaleResultRejected();
            return;
          }
          this.#markCellCpuReady(cell, generation, {
            providerId: provider.id,
            payload: result?.payload ?? result ?? null,
            cpuBytes: result?.cpuBytes ?? 0,
            gpuBytes: result?.gpuBytes ?? 0,
          });
        },
        onError: (error) => {
          if (error?.cancelled || error?.name === 'AbortError') {
            this.metrics.recordCancelledGeneration();
            return;
          }
          this.#handleCellFailure(cell, generation, error);
        },
      });
      if (!accepted) {
        allAccepted = false;
        break;
      }
    }
    if (!allAccepted) {
      this.#evictCell(cell, now);
    }
  }

  #markCellCpuReady(cell, generation, { providerId, payload, cpuBytes, gpuBytes }) {
    if (!cell.isGenerationCurrent(generation) || this.disposed) {
      this.metrics.recordStaleResultRejected();
      return;
    }
    const now = this.now();
    const slice = cell.providers.get(providerId);
    if (slice) {
      slice.state = CELL_STATE.CPU_READY;
      slice.payload = payload;
      slice.cpuBytes = cpuBytes;
      slice.gpuBytes = gpuBytes;
    }

    // Wait until all registered providers for this cell reach CPU_READY
    for (const s of cell.providers.values()) {
      if (s.state !== CELL_STATE.CPU_READY && s.state !== CELL_STATE.GPU_READY && s.state !== CELL_STATE.ACTIVE) {
        return;
      }
    }

    if (cell.state === CELL_STATE.REQUESTED || cell.state === CELL_STATE.GENERATING_LOADING) {
      cell.transition(CELL_STATE.CPU_READY, now);
      if (cell.requestedAt !== null) {
        this.metrics.recordRequestToCpu(now - cell.requestedAt);
      }
    }

    if (this.#providersRenderReady(cell)) this.#scheduleGpuReady(cell);
  }

  #scheduleGpuReady(cell) {
    const generation = cell.generation;
    this.scheduler.enqueue({
      cellKey: cell.key,
      providerId: 'core',
      generation,
      stage: TASK_STAGE.GPU_UPLOAD,
      priorityTier: cell.priorityTier,
      score: cell.score,
      run: () => {
        if (!cell.isGenerationCurrent(generation) || this.disposed) {
          this.metrics.recordStaleResultRejected();
          return;
        }
        if (cell.state !== CELL_STATE.CPU_READY || !this.#providersRenderReady(cell)) return;
        const gpuStart = this.now();
        for (const provider of this.providers.values()) {
          const provSlice = cell.providers.get(provider.id);
          if (!provSlice) continue;
          if (typeof provider.prepareShaders === 'function') {
            const shaderStart = this.now();
            provider.prepareShaders(cell, provSlice.payload);
            this.metrics.recordShaderPrepare(this.now() - shaderStart);
          }
          if (typeof provider.uploadToGpu === 'function') {
            const uploaded = provider.uploadToGpu(cell, provSlice.payload);
            if (uploaded && Number.isFinite(uploaded.gpuBytes)) {
              provSlice.gpuBytes = uploaded.gpuBytes;
            }
          }
          provSlice.state = CELL_STATE.GPU_READY;
        }
        const gpuDone = this.now();
        cell.transition(CELL_STATE.GPU_READY, gpuDone);
        if (cell.requestedAt !== null) {
          this.metrics.recordRequestToGpu(gpuDone - cell.requestedAt);
        }
        // Atomic handoff: only activate (and hide proxy) once GPU_READY
        this.#scheduleActivate(cell);
        return gpuDone - gpuStart;
      },
      onError: (error) => this.#handleCellFailure(cell, generation, error),
    });
  }

  #scheduleActivate(cell) {
    const generation = cell.generation;
    this.scheduler.enqueue({
      cellKey: cell.key,
      providerId: 'core',
      generation,
      stage: TASK_STAGE.ACTIVATE,
      priorityTier: cell.priorityTier,
      score: cell.score,
      run: () => {
        if (!cell.isGenerationCurrent(generation) || this.disposed) {
          this.metrics.recordStaleResultRejected();
          return;
        }
        if (cell.state !== CELL_STATE.GPU_READY || !this.#providersRenderReady(cell)) return;
        const now = this.now();
        // Keep proxy visible until this atomic activation completes
        this.#notifyProvidersActivate(cell);
        cell.transition(CELL_STATE.ACTIVE, now);
        this.hlodCoordinator?.onCellActivated?.(cell);
        if (cell.requestedAt !== null) {
          this.metrics.recordRequestToActive(now - cell.requestedAt);
        }
        this.emit({ kind: 'cell-activated', cell });
      },
      onError: (error) => this.#handleCellFailure(cell, generation, error),
    });
  }

  #notifyProvidersActivate(cell) {
    for (const provider of this.providers.values()) {
      const slice = cell.providers.get(provider.id);
      if (slice) slice.state = CELL_STATE.ACTIVE;
      provider.activateCell?.(cell, slice?.payload ?? null);
    }
  }

  #handleCellFailure(cell, generation, error) {
    if (!cell.isGenerationCurrent(generation) || this.disposed) return;
    cell.markFailed(error, this.now());
    // Leave HLOD proxy visible so authoritative simulation continues undisturbed
    this.hlodCoordinator?.onCellFailed?.(cell);
    this.emit({ kind: 'cell-failed', cell, error });
  }

  #isWithinRetentionRadius(cell, activeSources) {
    const retentionRadius = this.config.residency.retentionRadiusCells;
    for (const source of activeSources) {
      if (source.type === STREAMING_SOURCE_TYPE.CAMERA) continue;
      const origin = worldToPartitionCell(
        source.worldPosition.x,
        source.worldPosition.z,
        this.cellSizeMeters,
        { invertZ: this.invertZ },
      );
      const chebyshev = Math.max(Math.abs(cell.cx - origin.cx), Math.abs(cell.cz - origin.cz));
      if (chebyshev <= retentionRadius) return true;
    }
    return false;
  }

  #reconcileUndesiredCells(desiredByKey, activeSources, budgetStatus, now) {
    const retentionMs = this.config.residency.retentionMs;

    for (const cell of this.cells.values()) {
      if (desiredByKey.has(cell.key)) continue;
      if (cell.state === CELL_STATE.UNLOADED) {
        this.cells.delete(cell.key);
        continue;
      }
      cell.priorityTier = PRIORITY_TIER.EVICTABLE;
      cell.score = -Infinity;

      const manifest = this.manifests.get(cell.key);
      const layerDisabled = Boolean(manifest && !manifest.hasAnyActiveLayer(this.activeContentLayers));
      const withinRetention = !layerDisabled
        && !budgetStatus.overHardMemory
        && this.#isWithinRetentionRadius(cell, activeSources);

      if (cell.state === CELL_STATE.ACTIVE) {
        cell.transition(CELL_STATE.RETAINED, now);
        for (const provider of this.providers.values()) {
          provider.retainCell?.(cell);
        }
      } else if (cell.state === CELL_STATE.RETAINED) {
        if (withinRetention) continue;
        const age = now - (cell.retainedAt ?? now);
        if (age >= retentionMs || budgetStatus.overHardMemory) {
          this.#evictCell(cell, now);
        }
      } else if (cell.state === CELL_STATE.REQUESTED
          || cell.state === CELL_STATE.GENERATING_LOADING
          || cell.state === CELL_STATE.CPU_READY
          || cell.state === CELL_STATE.GPU_READY
          || cell.state === CELL_STATE.FAILED) {
        if (withinRetention) continue;
        this.#evictCell(cell, now);
      }
    }
  }

  #evaluateBudget() {
    const estimate = this.budget.evaluate({
      cells: this.cells,
      pendingGpuCommits: this.scheduler.mainThreadQueuedCount,
      resourceCacheBytes: this.resourceCache.totalBytes,
    });
    const rendererPressure = this.config.enabled
      ? this.providers.get('terrain')?.getRendererMemoryPressure?.(this.lastBudgetStatus?.rendererPressure?.active) ?? null
      : null;
    return { ...estimate, rendererPressure,
      pauseSpeculativeWorkers: estimate.pauseSpeculativeWorkers || rendererPressure?.active === true };
  }

  #evictRetainedUnderPressure(desiredByKey, now) {
    const retained = [];
    for (const cell of this.cells.values()) {
      if (cell.state === CELL_STATE.RETAINED && !desiredByKey.has(cell.key)) {
        retained.push(cell);
      }
    }
    retained.sort((a, b) => (a.retainedAt ?? 0) - (b.retainedAt ?? 0));
    for (const cell of retained) {
      this.#evictCell(cell, now);
      const nextStatus = this.#evaluateBudget();
      if (!nextStatus.mustEvictRetained) break;
    }
    this.resourceCache.evictUnused();
  }

  #evictCell(cell, now) {
    if (cell.state === CELL_STATE.UNLOADED || cell.state === CELL_STATE.EVICTING) return;
    // Restore HLOD proxy BEFORE unloading near geometry so there is never an LOD hole
    this.hlodCoordinator?.onCellEvicting?.(cell);
    cell.transition(CELL_STATE.EVICTING, now);
    // Increment generation so any in-flight worker completion is rejected as stale
    cell.generation += 1;
    this.metrics.recordCellEvicted(cell, now);

    for (const provider of this.providers.values()) {
      const slice = cell.providers.get(provider.id);
      try {
        provider.evictCell?.(cell, slice?.payload ?? null);
      } catch (error) {
        console.error(`Provider ${provider.id} failed to evict cell ${cell.key}.`, error);
      }
    }

    cell.transition(CELL_STATE.UNLOADED, now);
    cell.wasPrefetched = false;
    cell.becameDemanded = false;
    cell.readyBeforeDemand = false;
    // Remove unloaded record so `this.cells` stays bounded over long travel distances.
    this.cells.delete(cell.key);
    this.emit({ kind: 'cell-evicted', cell });
  }

  #resolveTeleportWaiters() {
    if (this.teleportWaiters.size === 0) return;
    for (const [sourceId, waiter] of this.teleportWaiters.entries()) {
      if (!this.sources.has(sourceId)) {
        this.teleportWaiters.delete(sourceId);
        waiter.resolve({ cancelled: true, expired: true, sourceId });
        continue;
      }
      if (this.areCellsReady(waiter.requiredKeys)) {
        this.teleportWaiters.delete(sourceId);
        waiter.resolve({ cancelled: false, sourceId, requiredKeys: waiter.requiredKeys });
      }
    }
  }

  getStatus() {
    return {
      enabled: this.config.enabled,
      hidden: this.hidden,
      sources: this.sources.size,
      trackedCells: this.cells.size,
      fastPathSkips: this.fastPathSkips,
      activeContentLayers: [...this.activeContentLayers],
      providers: [...this.providers.keys()],
      rendererReadiness: {
        checkedProviders: [...this.providers.values()].filter(provider => typeof provider.getRenderReadiness === 'function').map(provider => provider.id),
        unverifiedProviders: [...this.providers.values()].filter(provider => typeof provider.getRenderReadiness !== 'function' || provider.readinessScope === 'window' || provider.readinessScope === 'partial-cell').map(provider => provider.id),
        windowProviders: [...this.providers.values()].filter(provider => provider.readinessScope === 'window').map(provider => provider.id),
      },
      budget: this.lastBudgetStatus,
      scheduler: {
        workerInFlight: this.scheduler.workerInFlightCount,
        workerQueued: this.scheduler.workerQueuedCount,
        mainThreadQueued: this.scheduler.mainThreadQueuedCount,
        workerUtilisation: this.scheduler.workerUtilisation,
      },
      hlod: this.hlodCoordinator?.getStats?.() ?? null,
      resourceCache: this.resourceCache.getStats(),
      metrics: this.metrics.getSnapshot(),
    };
  }

  /** Expensive diagnostics are explicit; the frame budget uses residency estimates. */
  getMemoryDiagnostics() {
    const providers = {};
    for (const provider of this.providers.values()) {
      if (provider.getMemoryDiagnostics) providers[provider.id] = provider.getMemoryDiagnostics();
    }
    return { residencyEstimate: this.#evaluateBudget(), resourceCache: this.resourceCache.getStats(), providers };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const [sourceId, waiter] of this.teleportWaiters.entries()) {
      waiter.resolve({ cancelled: true, sourceId });
    }
    this.teleportWaiters.clear();
    this.scheduler.clear();
    const now = this.now();
    for (const cell of this.cells.values()) {
      if (cell.state !== CELL_STATE.UNLOADED) {
        this.#evictCell(cell, now);
      }
    }
    this.cells.clear();
    this.manifests.clear();
    for (const provider of this.providers.values()) {
      provider.onDetach?.(this);
    }
    this.providers.clear();
    this.resourceCache.dispose();
    this.entityIndex.clear();
    this.sources.clear();
    this.listeners.clear();
  }
}
