import { settlementPlanIndexJob } from '../SettlementPlanIndex.js';
import { SETTLEMENT_PLAN_VERSION } from '../SettlementPlanner.js';
import { PerfCounters } from '../../../performance/qa/PerfCounters.js';
import { DISTRICT_LOD, validDistrictRanges } from './SettlementDistrictLod.js';
import { SettlementRequestRetry } from './SettlementRequestRetry.js';
import { SettlementSkylineCodec } from '../../../../cache/SettlementSkylineCodec.js';
import { createSettlementSkylineCacheKey } from '../../../../cache/SettlementSkylineRecipe.js';

function settlementReachBounds(entry) {
  const s = entry?.settlement;
  if (!s || !Number.isFinite(s.cellX) || !Number.isFinite(s.cellZ)) return null;
  const reach = Math.ceil((entry.reachCells ?? 64) + 16);
  return [s.cellX - reach, s.cellX + reach, s.cellZ - reach, s.cellZ + reach];
}

function captureLocalEditSnapshot(store, bounds) {
  if (!store || !bounds) return null;
  const tiles = store.tileOverrides;
  const heights = store.heightOverrides;
  const hasTiles = typeof tiles?.entriesInRect === 'function' && typeof tiles?.signature === 'function';
  const hasHeights = typeof heights?.entriesInRect === 'function' && typeof heights?.signature === 'function';
  if (!hasTiles && !hasHeights) {
    return {
      bounds,
      tileSig: null,
      heightSig: null,
      overrides: null,
    };
  }
  return {
    bounds,
    tileSig: hasTiles ? tiles.signature(...bounds) : null,
    heightSig: hasHeights ? heights.signature(...bounds) : null,
    overrides: {
      tiles: hasTiles ? tiles.entriesInRect(...bounds) : [],
      heights: hasHeights ? heights.entriesInRect(...bounds) : [],
    },
  };
}

function localEditSnapshotMatches(store, snapshot) {
  if (!snapshot) return true;
  const { bounds, tileSig, heightSig } = snapshot;
  if (tileSig !== null && store?.tileOverrides?.signature?.(...bounds) !== tileSig) return false;
  if (heightSig !== null && store?.heightOverrides?.signature?.(...bounds) !== heightSig) return false;
  return true;
}

function validateSettlementResult(id, result) {
  if (result?.settlementId !== id || result.plan?.id !== id || result.plan.version !== SETTLEMENT_PLAN_VERSION) {
    throw new Error(`Settlement ${id} returned a mismatched plan.`);
  }
  if (!(result.skyline?.positions instanceof Float32Array) || !(result.skyline.normals instanceof Float32Array)
    || !(result.skyline.colors instanceof Float32Array) || !(result.skyline.indices instanceof Uint32Array)
    || !Number.isFinite(result.skyline.sphere?.radius) || !validDistrictRanges(result.skyline)) {
    throw new Error(`Settlement ${id} returned invalid skyline data.`);
  }
}

/** Worker planning + DDC persistence (`drusniel.settlement`), then bounded index installation. */
export class SettlementPlanPreparation {
  constructor(onReady = () => {}, retryOptions = {}) {
    this.onReady = onReady;
    this.requests = new Map();
    this.epoch = 0;
    this.consumers = new Map();
    this.pinned = new Set();
    this.retry = new SettlementRequestRetry(retryOptions);
  }

  reset() {
    this.field?.planCache?.release(this);
    this.epoch++;
    for (const id of this.requests.keys()) this.store?.chunkWorker?.cancelSettlementPlan?.(id);
    this.requests.clear();
    this.consumers.clear();
    this.pinned = new Set();
  }

  configure(field, store) {
    if (field === this.field && store === this.store && store.baseTerrainRevision === this.revision) return;
    this.reset();
    this.field = field;
    this.store = store;
    this.revision = store.baseTerrainRevision;
  }

  get(entry, priority = 0, consumer = this) {
    if (!this.consumers.has(consumer)) this.begin(consumer);
    this.consumers.get(consumer).add(entry.settlement.id);
    // Only growth reaches the cache here; end() settles the set, and a pass may repeat an id many times.
    if (!this.pinned.has(entry.settlement.id)) {
      this.pinned.add(entry.settlement.id);
      this.field?.planCache?.pin(this, this.pinned);
    }
    if (entry.plan !== undefined && entry.skyline !== undefined) {
      this.field?.planCache?.retain(entry);
      return entry.plan;
    }
    const id = entry.settlement.id;
    const existing = this.requests.get(id);
    if (existing) {
      if (priority < existing.priority) {
        existing.priority = priority;
        this.store?.chunkWorker?.reprioritizeSettlementPlan?.(id, priority);
      }
      if (this.retry.due(existing)) this.start(id, existing);
      return entry.plan ?? null;
    }
    const request = { entry, priority, epoch: this.epoch, job: null, error: null, attempts: 0 };
    this.requests.set(id, request);
    this.start(id, request);
    return entry.plan ?? null;
  }

  start(id, request) {
    request.attempts++;
    request.error = null;
    const store = this.store;
    const worker = store?.chunkWorker;
    const derivedCache = store?.derivedCache;
    if (!worker) {
      this.retry.fail(request, new Error('Settlement planning requires the terrain worker.'));
      return;
    }

    // Synchronous worker path when DDC is disabled/absent (keeps existing sync-request unit tests exact).
    if (!derivedCache?.enabled) {
      PerfCounters.inc('settlementPlansRequested');
      worker.request(0, 0, { settlementPlanId: id, priority: request.priority }).then(result => {
        if (request.epoch !== this.epoch || this.requests.get(id) !== request) return;
        validateSettlementResult(id, result);
        request.plan = result.plan;
        request.skyline = result.skyline;
        request.job = settlementPlanIndexJob(result.plan);
      }).catch(error => {
        if (request.epoch === this.epoch && this.requests.get(id) === request) this.retry.fail(request, error);
      });
      return;
    }

    this.#startWithDerivedCache(id, request, store, worker, derivedCache);
  }

  async #startWithDerivedCache(id, request, store, worker, derivedCache) {
    const sourceBaseRevision = store.baseTerrainRevision;
    const sourceWorldEpoch = store.worldStateEpoch;
    const bounds = settlementReachBounds(request.entry);
    const editSnapshot = captureLocalEditSnapshot(store, bounds);
    const isCurrent = () => (
      request.epoch === this.epoch
      && this.requests.get(id) === request
      && store === this.store
      && store.baseTerrainRevision === sourceBaseRevision
      && store.worldStateEpoch === sourceWorldEpoch
    );

    try {
      let cacheKey = null;
      try {
        cacheKey = await createSettlementSkylineCacheKey({
          generatorMetadata: store.generator?.toMetadata?.() ?? { worldSeed: this.field?.worldSeed ?? 0 },
          baseTerrain: store.baseTerrain ?? null,
          settlement: request.entry.settlement,
          reachCells: request.entry.reachCells ?? 0,
          districtCellMetres: DISTRICT_LOD.cellMetres,
          districtMinBuildings: DISTRICT_LOD.minBuildings,
          planVersion: SETTLEMENT_PLAN_VERSION,
          terrainOverrides: editSnapshot?.overrides ?? null,
        });
        if (!isCurrent()) return;
        const cached = await derivedCache.get(cacheKey, SettlementSkylineCodec);
        if (!isCurrent()) return;
        if (cached) {
          if (localEditSnapshotMatches(store, editSnapshot)) {
            validateSettlementResult(id, cached);
            PerfCounters.inc('settlementPlansDdcHits');
            request.plan = cached.plan;
            request.skyline = cached.skyline;
            request.job = settlementPlanIndexJob(cached.plan);
            return;
          }
          derivedCache.metrics?.recordStaleRejected(cacheKey.domain);
          cacheKey = null;
        }
      } catch {
        cacheKey = null;
      }

      if (!isCurrent()) return;
      PerfCounters.inc('settlementPlansRequested');
      const genStartedAt = performance.now();
      const result = await worker.request(0, 0, { settlementPlanId: id, priority: request.priority });
      const generateMs = performance.now() - genStartedAt;
      if (!isCurrent()) return;
      validateSettlementResult(id, result);

      if (cacheKey && derivedCache.enabled) {
        if (localEditSnapshotMatches(store, editSnapshot)) {
          derivedCache.metrics?.recordGenerate(cacheKey.domain, generateMs);
          derivedCache.putAsync(cacheKey, result, SettlementSkylineCodec, {
            generateMs,
            speculative: Number.isFinite(request.priority) && request.priority > 520,
          });
        } else {
          derivedCache.metrics?.recordStaleRejected(cacheKey.domain);
        }
      }

      request.plan = result.plan;
      request.skyline = result.skyline;
      request.job = settlementPlanIndexJob(result.plan);
    } catch (error) {
      if (isCurrent()) this.retry.fail(request, error);
    }
  }

  begin(consumer = this) { this.consumers.set(consumer, new Set()); }
  release(consumer) { this.consumers.delete(consumer); this.end(); }
  end() {
    this.pinned = new Set([...this.consumers.values()].flatMap(ids => [...ids]));
    this.field?.planCache?.pin(this, this.pinned);
    for (const id of this.requests.keys()) if (!this.pinned.has(id)) {
      this.store?.chunkWorker?.cancelSettlementPlan?.(id);
      this.requests.delete(id);
    }
  }

  advance(shouldYield) {
    const started = performance.now();
    try {
      for (const [id, request] of this.requests) {
        if (request.entry.plan !== undefined && request.entry.skyline !== undefined) { this.requests.delete(id); continue; }
        if (this.retry.due(request) && !shouldYield()) this.start(id, request);
        if (!request.job) continue;
        if (request.entry.plan !== undefined) {
          request.entry.skyline = request.skyline;
          this.field?.planCache?.retain(request.entry);
          this.requests.delete(id); this.onReady(); continue;
        }
        while (!shouldYield()) {
          let step;
          try { step = request.job.next(); }
          catch (error) { this.retry.fail(request, error); break; }
          if (!step.done) continue;
          request.entry.plan = request.plan;
          request.entry.index = step.value;
          request.entry.skyline = request.skyline;
          this.field?.planCache?.retain(request.entry);
          this.requests.delete(id);
          this.onReady();
          break;
        }
        if (shouldYield()) return;
      }
    } finally { PerfCounters.inc('settlementPlanInstallationCpuMs', performance.now() - started); }
  }

  get pending() { return this.requests.size; }
  get errors() { return [...this.requests.values()].flatMap(r => r.error ? [r.error.message] : []); }
}
