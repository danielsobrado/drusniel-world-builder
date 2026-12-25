import { bakeTerrainMaterialPage } from '../materials/TerrainMaterialBakeCpu.js';
import { generatePreparedPlacementChunk } from './PreparedPlacementChunk.js';
import { generateBaseWorldChunk } from './generateWorldChunk.js';
import { sampleHeightVertices } from './HeightVertices.js';
import { createTerrainWorkerBaseTerrain } from './TerrainWorkerBaseTerrain.js';
import { createWorldGenerator } from './WorldGeneratorFactory.js';
import { WorkerPriorityQueue } from './WorkerPriorityQueue.js';
import { chunkKey } from './WorldCoordinates.js';
import { generateSettlementPlan, generateSettlementRegistry } from './settlements/SettlementPlanRequest.js';
import { SettlementWorkerConnections } from './SettlementWorkerConnections.js';
import { PerfCounters } from '../performance/qa/PerfCounters.js';
import { preparedWaterTerrain } from '../water/PreparedWaterTerrain.js';

const DEFAULT_MAX_IN_FLIGHT_PER_WORKER = 1;
const MAX_WORKER_COUNT = 8;
const MAX_WORKER_RESTARTS = 2;

function disposedError() {
  return new Error('World chunk worker was disposed.');
}

function supersededWorkerError() {
  const error = new Error('World chunk request superseded by worker configuration.');
  error.cancelled = true;
  return error;
}

function retryableWorkerError(message) {
  const error = new Error(message);
  error.retryable = true;
  return error;
}

/** Resolve the worker pool size from an explicit override or CPU cores. */
export function resolveWorkerCount(requested, hardwareConcurrency = null) {
  if (Number.isFinite(requested) && requested > 0) {
    return Math.min(MAX_WORKER_COUNT, Math.max(1, Math.floor(requested)));
  }
  const detectedCores = hardwareConcurrency
    ?? ((typeof navigator !== 'undefined' && Number.isFinite(navigator.hardwareConcurrency))
      ? navigator.hardwareConcurrency
      : 4);
  const cores = Number.isFinite(detectedCores) && detectedCores > 0
    ? Math.max(1, Math.floor(detectedCores))
    : 4;
  // Leave one core for the main thread when possible.
  return Math.min(MAX_WORKER_COUNT, Math.max(1, cores - 1));
}

export function resolveMaxInFlightPerWorker(requested) {
  if (!Number.isFinite(requested) || requested <= 0) {
    return DEFAULT_MAX_IN_FLIGHT_PER_WORKER;
  }
  return Math.max(1, Math.floor(requested));
}

/**
 * Pool of chunk-generation workers.
 *
 * Requests are held in a client-side priority queue and dispatched to the
 * least-busy worker (up to `maxInFlightPerWorker` each). Holding jobs here —
 * rather than posting them all into a single worker's message queue — is what
 * makes priority and cancellation meaningful: the player's next chunk can jump
 * ahead of far prefetch chunks, and a chunk that leaves the resident set before
 * it starts generating can be dropped.
 */
export class WorldChunkWorkerClient {
  constructor({
    chunkSize,
    generator,
    surfaceMaskConfig = null,
    vegetationScatterConfig = null,
    seaDiffractionConfig = null,
    workerCount = null,
    maxInFlightPerWorker = DEFAULT_MAX_IN_FLIGHT_PER_WORKER,
    allowMainThreadFallback = typeof window === 'undefined' && typeof Worker !== 'function',
    settlementLane = false,
  }) {
    this.chunkSize = chunkSize;
    this.generator = generator.toMetadata();
    this.baseTerrain = null;
    this.worldGenerator = null;
    this.surfaceMaskConfig = surfaceMaskConfig;
    this.vegetationScatterConfig = vegetationScatterConfig;
    this.seaDiffractionConfig = seaDiffractionConfig;
    this.maxInFlightPerWorker = resolveMaxInFlightPerWorker(maxInFlightPerWorker);
    this.nextId = 1;
    this.pending = new Map();      // id -> { resolve, reject, workerIndex }
    this.queue = new WorkerPriorityQueue(); // waiting jobs (not yet dispatched)
    this.queuedByKey = new Map();  // chunk key -> queued job (for cancel/reprioritize)
    this.disposed = false;
    this.allowMainThreadFallback = allowMainThreadFallback;
    this.settlementLane = settlementLane;
    this.settlementWorker = null;
    this.unavailableReason = null;
    this.workers = [];
    this.inFlight = [];
    this.workerRestartCounts = [];
    this.configurationRevision = 0;
    this.settlementCacheStatuses = new Map();
    this.backpressureGate = null;
    this.settlementConnections = settlementLane ? null : new SettlementWorkerConnections(this);

    if (typeof Worker === 'function') {
      const count = resolveWorkerCount(workerCount);
      let firstCreationError = null;
      for (let index = 0; index < count; index += 1) {
        try {
          this.workers[index] = this.createWorker(index);
          this.workerRestartCounts[index] = 0;
        } catch (error) {
          firstCreationError ??= error;
          this.workers[index] = null;
          this.workerRestartCounts[index] = MAX_WORKER_RESTARTS + 1;
        }
        this.inFlight[index] = 0;
      }
      if (this.workerCount === 0) {
        console.warn(
          'World chunk workers are unavailable; terrain streaming is paused.',
          firstCreationError,
        );
        this.disablePool(firstCreationError);
      } else if (firstCreationError) {
        console.warn('Some world chunk workers could not start; using reduced capacity.', firstCreationError);
      }
    }
  }

  createWorker(workerIndex) {
    const worker = new Worker(
      new URL('./worldChunk.worker.js', import.meta.url),
      { type: 'module' },
    );
    worker.addEventListener('message', (event) => {
      if (this.workers[workerIndex] === worker) this.onMessage(event, workerIndex);
    });
    worker.addEventListener('messageerror', (event) => this.onMessageError(event, workerIndex, worker));
    worker.addEventListener('error', (event) => this.onError(event, workerIndex, worker));
    return worker;
  }

  disablePool(reason = null) {
    this.unavailableReason = reason?.message ?? 'World chunk workers are unavailable. Terrain streaming is paused.';
    this.workers = [];
    this.inFlight = [];
    this.workerRestartCounts = [];
  }

  get workerCount() {
    return this.workers.reduce((count, worker) => count + Number(Boolean(worker)), 0);
  }

  ensureWorldGenerator() {
    this.worldGenerator ??= createWorldGenerator(this.generator, this.baseTerrain);
    return this.worldGenerator;
  }

  generateOnMainThread(request) {
    if (!this.allowMainThreadFallback) {
      const error = new Error(this.unavailableReason ?? 'World chunk workers are unavailable. Terrain streaming is paused.');
      error.streamingUnavailable = true;
      return Promise.reject(error);
    }
    const revision = this.configurationRevision;
    return Promise.resolve()
      .then(() => {
        if (this.disposed) throw disposedError();
        if (revision !== this.configurationRevision) throw supersededWorkerError();
        if (request.materialBakeRequest) return bakeTerrainMaterialPage(request.materialBakeRequest);
        if (request.sourcePreparation) return createWorldGenerator(request.sourcePreparation.metadata,
          request.sourcePreparation.source).prepareWaterTerrain();
        if (request.settlementRegistry) return generateSettlementRegistry(this.ensureWorldGenerator());
        if (request.settlementPlanId !== null && request.settlementPlanId !== undefined) {
          return generateSettlementPlan(this.ensureWorldGenerator(), request.settlementPlanId);
        }
        if (request.heightVertices) return sampleHeightVertices(request, this.ensureWorldGenerator());
        return request.placementSamplingConfig
          ? generatePreparedPlacementChunk(request, this.ensureWorldGenerator())
          : generateBaseWorldChunk({ ...request, worldGenerator: this.ensureWorldGenerator() });
      })
      .then((page) => {
        if (this.disposed) throw disposedError();
        if (revision !== this.configurationRevision) throw supersededWorkerError();
        return page;
      });
  }

  setBaseTerrain(baseTerrain) {
    this.settlementCacheStatuses.clear();
    const nextWorkerBaseTerrain = createTerrainWorkerBaseTerrain(baseTerrain);
    this.baseTerrain = nextWorkerBaseTerrain;
    this.waterPreparation = preparedWaterTerrain(baseTerrain, this.generator);
    this.worldGenerator = null;
    this.configurationRevision++;
    for (const key of this.queuedByKey.keys()) this.cancelQueued(key);
    this.settlementWorker?.setBaseTerrain(baseTerrain);
    for (let index = 0; index < this.workers.length; index += 1) {
      const worker = this.workers[index];
      if (!worker) continue;
      try {
        worker.postMessage({ type: 'configure', baseTerrain: this.baseTerrain,
          waterPreparation: this.waterPreparation, revision: this.configurationRevision });
      } catch (error) {
        this.handleWorkerFailure(
          index,
          worker,
          error instanceof Error ? error : new Error(String(error)),
        );
      }
    }
    this.settlementConnections?.configure();
  }

  settlementPool() {
    if (!this.settlementWorker) {
      this.settlementWorker = new WorldChunkWorkerClient({ chunkSize: this.chunkSize,
        generator: { toMetadata: () => this.generator }, workerCount: 1,
        settlementLane: true, allowMainThreadFallback: this.allowMainThreadFallback });
      this.settlementWorker.setBaseTerrain(this.baseTerrain);
    }
    return this.settlementWorker;
  }

  request(chunkX, chunkZ, { priority = 0, placementSamplingConfig = null, materialBakeRequest = null, terrainOverrides = null, settlementPlanId = null, settlementRegistry = false, sourcePreparation = null, heightVertices = null } = {}) {
    if (this.disposed) {
      return Promise.reject(disposedError());
    }
    if (!this.settlementLane && (settlementPlanId !== null || settlementRegistry || sourcePreparation)) {
      return this.settlementPool().request(chunkX, chunkZ, { priority, settlementPlanId, settlementRegistry, sourcePreparation });
    }
    const request = {
      chunkX,
      chunkZ,
      chunkSize: this.chunkSize,
      generator: this.generator,
      surfaceMaskConfig: this.surfaceMaskConfig,
      vegetationScatterConfig: this.vegetationScatterConfig,
      seaDiffractionConfig: this.seaDiffractionConfig,
      placementSamplingConfig,
      materialBakeRequest,
      terrainOverrides,
      settlementPlanId,
      settlementRegistry,
      sourcePreparation,
      heightVertices,
      sharedSettlementPlans: !this.settlementLane && Boolean(this.baseTerrain?.settlements?.length),
    };
    // CPU generation is an explicit non-browser backend; browser failure pauses streaming.
    if (this.workers.length === 0) {
      return this.generateOnMainThread(request);
    }

    const id = this.nextId;
    this.nextId += 1;
    const key = sourcePreparation ? `source-preparation:${id}` : settlementRegistry ? 'settlement-registry' : settlementPlanId !== null ? `settlement:${settlementPlanId}`
      : heightVertices ? `heights:${id}`
      : materialBakeRequest ? `material:${materialBakeRequest.descriptor.key}`
      : `${placementSamplingConfig ? 'placement:' : ''}${chunkKey(chunkX, chunkZ)}`;
    return new Promise((resolve, reject) => {
      if (this.queuedByKey.has(key)) {
        this.cancelQueued(key);
      }
      const job = {
        id,
        request,
        key,
        priority,
        resolve,
        reject,
        requestedAt: performance.now(),
      };
      this.queue.push(job);
      this.queuedByKey.set(key, job);
      this.pump();
      this.publishQueueCounters();
    });
  }

  publishQueueCounters() {
    if (this.settlementLane) return;
    PerfCounters.set('workerQueuedRequests', this.queue.length);
    PerfCounters.set('workerInFlightRequests', this.pending.size);
  }

  /** Raise/lower the priority of a still-queued request. No-op once dispatched. */
  reprioritize(chunkX, chunkZ, priority, namespace = '') {
    const job = this.queuedByKey.get(`${namespace}${chunkKey(chunkX, chunkZ)}`);
    if (!job) {
      return false;
    }
    const updated = this.queue.reprioritize(job, priority);
    if (updated) {
      this.pump();
    }
    return updated;
  }

  /** Re-score all queued terrain chunk requests (e.g. after focus or heading changes). */
  reprioritizeQueuedChunks(scoreChunk) {
    if (typeof scoreChunk !== 'function' || this.queue.length === 0) return 0;
    const updated = this.queue.reprioritizeAll(this.queuedByKey.values(), job => {
      const req = job.request;
      if (!req || !Number.isInteger(req.chunkX) || !Number.isInteger(req.chunkZ)
          || req.placementSamplingConfig || req.materialBakeRequest
          || req.settlementPlanId != null || req.settlementRegistry || req.sourcePreparation) {
        return undefined;
      }
      const next = scoreChunk(req.chunkX, req.chunkZ);
      return Number.isFinite(next) ? next : Number.POSITIVE_INFINITY;
    });
    if (updated > 0) {
      this.pump();
    }
    return updated;
  }

  /** Drop a request that has not started generating yet. */
  cancel(chunkX, chunkZ, namespace = '') {
    return this.cancelQueued(`${namespace}${chunkKey(chunkX, chunkZ)}`);
  }

  reprioritizeSettlementPlan(id, priority) {
    if (!this.settlementLane) return this.settlementWorker?.reprioritizeSettlementPlan(id, priority) ?? false;
    const job = this.queuedByKey.get(`settlement:${id}`);
    if (!job) return false;
    const updated = this.queue.reprioritize(job, priority);
    if (updated) this.pump();
    return updated;
  }

  cancelSettlementPlan(id) {
    return this.settlementLane ? this.cancelQueued(`settlement:${id}`) : this.settlementWorker?.cancelSettlementPlan(id) ?? false;
  }

  cancelSettlementRegistry() {
    return this.settlementLane ? this.cancelQueued('settlement-registry') : this.settlementWorker?.cancelSettlementRegistry() ?? false;
  }

  cancelQueued(key) {
    const job = this.queuedByKey.get(key);
    if (!job) {
      return false;
    }
    this.queuedByKey.delete(key);
    this.queue.remove(job.id);
    this.publishQueueCounters();
    const error = new Error('World chunk request cancelled.');
    error.cancelled = true;
    job.reject(error);
    return true;
  }

  pickWorker() {
    let best = -1;
    let bestLoad = Number.POSITIVE_INFINITY;
    for (let index = 0; index < this.workers.length; index += 1) {
      if (!this.workers[index]) continue;
      const load = this.inFlight[index];
      if (load < this.maxInFlightPerWorker && load < bestLoad) {
        best = index;
        bestLoad = load;
      }
    }
    return best;
  }

  setBackpressureGate(gate) {
    this.backpressureGate = typeof gate === 'function' ? gate : null;
  }

  pump() {
    if (this.disposed) {
      return;
    }
    while (this.queue.length > 0) {
      const workerIndex = this.pickWorker();
      if (workerIndex < 0) {
        break; // every worker is at capacity; wait for a completion
      }
      const nextJob = this.queue.peek();
      if (nextJob && this.backpressureGate?.(nextJob)) {
        if (!this.settlementLane) PerfCounters.inc('streamingBackpressureDeferrals');
        break;
      }
      const job = this.queue.shift();
      if (this.queuedByKey.get(job.key) === job) this.queuedByKey.delete(job.key);
      this.inFlight[workerIndex] += 1;
      this.pending.set(job.id, {
        resolve: job.resolve,
        reject: job.reject,
        workerIndex,
        requestedAt: job.requestedAt,
        configurationRevision: this.configurationRevision,
        dispatchedAt: performance.now(),
      });
      const worker = this.workers[workerIndex];
      try {
        worker.postMessage({ id: job.id, request: job.request });
      } catch (error) {
        this.pending.delete(job.id);
        this.inFlight[workerIndex] = Math.max(0, this.inFlight[workerIndex] - 1);
        const failure = error instanceof Error ? error : new Error(String(error));
        job.reject(failure);
        this.handleWorkerFailure(workerIndex, worker, failure);
      }
    }
  }

  onMessage(event, workerIndex = 0) {
    if (event.data?.type === 'settlement-plan-cache') {
      if (event.data.revision === this.configurationRevision) this.settlementCacheStatuses.set(workerIndex, event.data.status);
      return;
    }
    if (event.data?.type === 'settlement-plan-generated') {
      if (event.data.revision === this.configurationRevision) PerfCounters.inc('settlementWorkerPlansGenerated');
      return;
    }
    const { id, page, error } = event.data ?? {};
    const pending = this.pending.get(id);
    if (!pending || pending.workerIndex !== workerIndex) {
      return;
    }
    this.pending.delete(id);
    this.inFlight[pending.workerIndex] = Math.max(0, this.inFlight[pending.workerIndex] - 1);
    this.workerRestartCounts[pending.workerIndex] = 0;
    if (pending.configurationRevision !== this.configurationRevision) {
      pending.reject(supersededWorkerError());
    } else if (error) {
      pending.reject(Object.assign(new Error(typeof error === 'string' ? error : error.message),
        typeof error === 'object' ? { code: error.code, retryable: error.retryable === true } : {}));
    } else if (!page || typeof page !== 'object') {
      pending.reject(new Error('World chunk worker returned an invalid page.'));
    } else {
      const completedAt = performance.now();
      page.timings = {
        ...(page.timings ?? {}),
        workerCompleteMs: completedAt - pending.dispatchedAt,
        queueWaitMs: pending.dispatchedAt - pending.requestedAt,
      };
      pending.resolve(page);
    }
    this.pump();
    this.publishQueueCounters();
  }

  onMessageError(event, workerIndex, sourceWorker) {
    if (this.disposed || this.workers[workerIndex] !== sourceWorker) return;
    event.preventDefault?.();
    this.handleWorkerFailure(
      workerIndex,
      sourceWorker,
      retryableWorkerError('World chunk worker response could not be deserialized.'),
    );
  }

  onError(event, workerIndex, sourceWorker) {
    if (this.disposed) return;

    event.preventDefault?.();
    if (this.workers[workerIndex] !== sourceWorker) return;
    this.handleWorkerFailure(
      workerIndex,
      sourceWorker,
      retryableWorkerError(event.message || 'World chunk worker failed.'),
    );
  }

  handleWorkerFailure(workerIndex, sourceWorker, error) {
    if (this.disposed || this.workers[workerIndex] !== sourceWorker) return;

    sourceWorker?.terminate();
    this.settlementCacheStatuses.delete(workerIndex);
    this.workers[workerIndex] = null;

    for (const [id, pending] of this.pending.entries()) {
      if (pending.workerIndex !== workerIndex) continue;
      pending.reject(error);
      this.pending.delete(id);
    }
    this.inFlight[workerIndex] = 0;

    const restartCount = (this.workerRestartCounts[workerIndex] ?? 0) + 1;
    this.workerRestartCounts[workerIndex] = restartCount;
    if (restartCount <= MAX_WORKER_RESTARTS) {
      let replacement = null;
      try {
        replacement = this.createWorker(workerIndex);
        replacement.postMessage({ type: 'configure', baseTerrain: this.baseTerrain,
          waterPreparation: this.waterPreparation, revision: this.configurationRevision });
        this.workers[workerIndex] = replacement;
      } catch (replacementError) {
        replacement?.terminate();
        this.workers[workerIndex] = null;
        this.workerRestartCounts[workerIndex] = MAX_WORKER_RESTARTS + 1;
        console.error('Failed to replace world chunk worker.', replacementError);
      }
    } else {
      console.error(`World chunk worker ${workerIndex} disabled after repeated failures.`, error);
    }

    this.onWorkersChanged?.();
    try {
      this.settlementConnections?.connect(workerIndex);
    } catch (connectError) {
      console.error('Failed to connect replacement worker to settlement lane.', connectError);
    }

    if (this.workerCount === 0) {
      const queued = [...this.queue];
      this.queue.clear();
      this.queuedByKey.clear();
      console.warn('World chunk worker pool is unavailable; terrain streaming is paused.');
      this.disablePool(error);
      for (const job of queued) {
        this.generateOnMainThread(job.request).then(job.resolve, job.reject);
      }
      return;
    }

    this.pump();
    this.publishQueueCounters();
  }

  dispose() {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    if (this.settlementWorker) {
      this.settlementWorker.onWorkersChanged = null;
      this.settlementWorker.dispose();
      this.settlementWorker = null;
    }
    this.settlementConnections?.connected?.clear?.();
    this.settlementConnections = null;
    this.settlementCacheStatuses?.clear?.();
    this.onWorkersChanged = null;
    this.baseTerrain = null;
    this.waterPreparation = null;
    for (const worker of this.workers) {
      worker?.terminate();
    }
    this.workers = [];
    this.inFlight = [];
    this.workerRestartCounts = [];
    this.worldGenerator = null;
    const error = disposedError();
    for (const pending of this.pending.values()) {
      pending.reject(error);
    }
    this.pending.clear();
    for (const job of this.queue) {
      job.reject(error);
    }
    this.queue.clear();
    this.queuedByKey.clear();
  }
}
