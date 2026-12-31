import { PerfCounters } from '../performance/qa/PerfCounters.js';
import { partitionVegetationCandidates } from './PartitionVegetationPreparation.js';

/** Biome-scan chunks taken per frame even when the shared budget is spent. */
const SCAN_UNITS_UNDER_LOAD = 8;

/**
 * The key a variant is registered under in `prototypeIndicesByAsset`, and the
 * same key a `BiomeAssetPalette` selection names. Kept identical to the
 * expression in every view's build path so residency and palette pinning agree.
 */
export function variantKey(definition) {
  return definition.id ?? definition.scene;
}

/**
 * Which variants of a layer the given biomes need.
 *
 * A variant with no `tileIds` is authored as eligible everywhere the layer is,
 * so it is always required — those are the generic props that must be present
 * the moment the layer draws anything. Everything else is required only once one
 * of its biomes is inside the prefetch window. An empty list means nowhere, and
 * a `fallback` stands in for any biome that no other variant claims.
 *
 * `pinnedKeys` are palette selections. A pinned asset is required even when its
 * own `tileIds` does not claim the nearby biome: the user chose it for that
 * biome explicitly, and dropping it would silently fall back to the automatic
 * mix.
 */
export function requiredVariantKeys({ definitions, tileIds, pinnedKeys = null }) {
  const required = new Set();
  for (const definition of definitions ?? []) {
    const key = variantKey(definition);
    if (typeof key !== 'string' || key.length === 0) continue;
    if (pinnedKeys?.has(key)) {
      required.add(key);
      continue;
    }
    if (!Array.isArray(definition.tileIds) || definition.fallback) {
      required.add(key);
      continue;
    }
    if (definition.tileIds.some((tileId) => tileIds.has(tileId))) required.add(key);
  }
  return required;
}

/**
 * Lazy, biome-driven residency for authored scatter variants.
 *
 * Loading every configured variant at boot cost ~35 MB of GLB and 110 KTX2
 * transcodes before the first frame, nearly all of it for biomes the player was
 * nowhere near. This walks the terrain around the focus chunk instead, and pulls
 * a variant in only once one of the biomes it is authored for enters a prefetch
 * window wider than the layer's residency window.
 *
 * Two separate throttles keep that off the frame budget: at most
 * `maxConcurrentLoads` GLB fetches are in flight (their decode and transcode run
 * off-thread), and at most `appliesPerFrame` land per frame, because turning a
 * loaded scene into prototypes and instanced renderers is main-thread work.
 */
export class StylizedVariantResidency {
  constructor({
    terrainView,
    revisionTracker = null,
    biomeAssetPalette = null,
    layers = [],
    prefetchChunks = 4,
    samplesPerChunkAxis = 4,
    appliesPerFrame = 1,
    maxConcurrentLoads = 2,
    // While a load is boosted: more fetches at once, and as many installs as the frame budget holds.
    loadingConcurrentLoads = 6,
    isLoading = () => false,
    rescanIntervalMs = 500,
    manageRequests = false,
    // A model the server does not have (404) is absent from this checkout, not broken: in a dev
    // build it is listed and skipped instead of blocking entry, so a partial asset copy still plays
    // (README "Getting the 3D models"). Production keeps it an error: there it is a broken deploy.
    absentIsOptional = import.meta.env?.DEV === true,
  }) {
    this.terrainView = terrainView;
    this.revisionTracker = revisionTracker;
    this.biomeAssetPalette = biomeAssetPalette;
    this.layers = layers;
    this.prefetchChunks = prefetchChunks;
    this.samplesPerChunkAxis = Math.max(1, samplesPerChunkAxis);
    this.appliesPerFrame = Math.max(1, appliesPerFrame);
    this.maxConcurrentLoads = Math.max(1, maxConcurrentLoads);
    this.loadingConcurrentLoads = Math.max(this.maxConcurrentLoads, loadingConcurrentLoads);
    this.isLoading = isLoading;
    this.rescanIntervalMs = rescanIntervalMs;
    this.manageRequests = manageRequests;
    // Every layer scans the same window — the widest one any layer asks for.
    // A layer with a tighter residency then prefetches slightly earlier than it
    // strictly needs to, which is the harmless direction to be wrong in.
    this.scanRadiusChunks = layers.reduce(
      (widest, layer) => Math.max(widest, (layer.residentRadius ?? 1) + prefetchChunks),
      prefetchChunks,
    );
    this.chunkTileCache = new Map();
    // Four scan windows, so a long exploration cannot grow it without limit.
    this.chunkTileCacheLimit = 4 * (2 * this.scanRadiusChunks + 1) ** 2;
    this.requested = new Set();
    this.failed = new Set();
    this.absentIsOptional = absentIsOptional;
    /** Ids whose model the server answered 404 for; a subset of `failed`, never retried. */
    this.absent = new Set();
    this.pendingLoads = [];
    this.pendingApplies = [];
    this.activeApply = null;
    this.inFlight = 0;
    this.inFlightIds = new Set();
    this.inFlightLeases = new Map();
    this.evictableInstalls = new Map();
    this.pendingEviction = new Set();
    this.lastScanAt = -Infinity;
    this.lastScanKey = null;
    this.scanJob = null;
    this.disposed = false;
  }

  /** `${layerId}|${variantKey}`, the identity used by every queue here. */
  static requestId(layerId, key) {
    return `${layerId}|${key}`;
  }

  /**
   * Tile IDs present within the prefetch window.
   *
   * Sampled on a sparse grid rather than per cell: this only has to discover
   * which biomes are nearby, and a biome large enough to be worth streaming a
   * prop set for is far wider than the sample stride.
   */
  scanNearbyTileIds(radius = this.scanRadiusChunks, focus = this.terrainView.focusChunk) {
    const iterator = this.scanTileIdsJob(radius, focus);
    let step;
    do { step = iterator.next(); } while (!step.done);
    return step.value;
  }

  *scanTileIdsJob(radius, focus) {
    const worldStore = this.terrainView.worldStore;
    const chunkSize = worldStore.chunkSize;
    const stride = Math.max(1, Math.floor(chunkSize / this.samplesPerChunkAxis));
    const tileIds = new Set();
    for (let chunkZ = focus.chunkZ - radius; chunkZ <= focus.chunkZ + radius; chunkZ += 1) {
      for (let chunkX = focus.chunkX - radius; chunkX <= focus.chunkX + radius; chunkX += 1) {
        const offsetX = chunkX - focus.chunkX;
        const offsetZ = chunkZ - focus.chunkZ;
        // Circular window: the corners of the square are further away than the
        // radius promises, and pulling their biomes in early defeats the point.
        if (offsetX * offsetX + offsetZ * offsetZ > radius * radius) continue;
        for (const tileId of this.chunkTileIds(chunkX, chunkZ, chunkSize, stride)) {
          tileIds.add(tileId);
        }
        yield;
      }
    }
    return tileIds;
  }

  chunkTileIds(chunkX, chunkZ, chunkSize, stride) {
    const cacheKey = `${chunkX}:${chunkZ}`;
    const revision = this.revisionTracker?.signature(chunkX, chunkZ, 0) ?? '';
    const cached = this.chunkTileCache.get(cacheKey);
    if (cached && cached.revision === revision) return cached.tileIds;
    const tileIds = new Set();
    const baseX = chunkX * chunkSize;
    const baseZ = chunkZ * chunkSize;
    for (let localZ = 0; localZ < chunkSize; localZ += stride) {
      for (let localX = 0; localX < chunkSize; localX += stride) {
        const tileId = this.terrainView.tileMap.get(baseX + localX, baseZ + localZ);
        if (Number.isInteger(tileId)) tileIds.add(tileId);
      }
    }
    // Refreshing a stale revision keeps its older position; that only evicts it sooner.
    this.chunkTileCache.set(cacheKey, { revision, tileIds });
    if (this.chunkTileCache.size > this.chunkTileCacheLimit) {
      this.chunkTileCache.delete(this.chunkTileCache.keys().next().value);
    }
    return tileIds;
  }

  /** Palette selections for the nearby biomes, which pin a variant regardless of its own `tileIds`. */
  pinnedKeysForLayer(layer, tileIds) {
    if (!this.biomeAssetPalette || !layer.paletteLayerId) return null;
    const pinned = new Set();
    for (const tileId of tileIds) {
      const key = this.biomeAssetPalette.getSelection(tileId, layer.paletteLayerId);
      if (key) pinned.add(key);
    }
    return pinned;
  }

  rescan() {
    const job = this.rescanJob({ ...this.terrainView.focusChunk }, this.predictedFocus,
      partitionVegetationCandidates(this.terrainView));
    while (!job.next().done) { /* explicit synchronous callers */ }
  }

  *rescanJob(focus, predicted, partitionCandidates = null) {
    const nearTileIds = this.manageRequests ? yield* this.scanTileIdsJob(1, focus) : null;
    const windows = new Map();
    let predictedIds = null;
    if (partitionCandidates !== null) {
      predictedIds = new Set();
      const chunkSize = this.terrainView.worldStore.chunkSize;
      const stride = Math.max(1, Math.floor(chunkSize / this.samplesPerChunkAxis));
      for (const { cx, cz } of partitionCandidates) {
        for (const id of this.chunkTileIds(cx, cz, chunkSize, stride)) predictedIds.add(id);
        yield;
      }
    } else if (this.manageRequests && predicted) {
      predictedIds = yield* this.scanTileIdsJob(2, predicted);
    }
    for (const layer of this.layers) {
      const radius = (layer.residentRadius ?? 1) + this.prefetchChunks;
      if (!windows.has(radius)) windows.set(radius, yield* this.scanTileIdsJob(radius, focus));
      const tileIds = new Set(windows.get(radius));
      if (predictedIds) for (const id of predictedIds) tileIds.add(id);
      // Sparse predictive samples must not exclude a small biome actually resident.
      for (const slot of this.terrainView.slots ?? []) {
        const descriptor = slot.descriptor;
        if (!descriptor || !slot.page?.tiles || slot.loading
          || Math.hypot(descriptor.chunkX - focus.chunkX, descriptor.chunkZ - focus.chunkZ) > radius) continue;
        const cached = this.residentTileIds ??= new WeakMap();
        let entry = cached.get(slot.page);
        if (!entry || entry.revision !== slot.pageRevision) {
          entry = { revision: slot.pageRevision, ids: new Set(slot.page.tiles) };
          cached.set(slot.page, entry);
        }
        for (const id of entry.ids) tileIds.add(id);
        yield;
      }
      const allowed = layer.eligibleTileIds?.length ? new Set(layer.eligibleTileIds) : null;
      const eligible = allowed ? new Set([...tileIds].filter(id => allowed.has(id))) : tileIds;
      const required = allowed && eligible.size === 0 && tileIds.size > 0
        ? new Set() : requiredVariantKeys({
        definitions: layer.definitions,
        tileIds: eligible,
        pinnedKeys: this.pinnedKeysForLayer(layer, eligible),
      });
      layer.requiredKeys = required;
      if (this.evictableInstalls.has(layer)) this.pendingEviction.add(layer);
      if (nearTileIds) {
        layer.urgentKeys = requiredVariantKeys({ definitions: layer.definitions, tileIds: nearTileIds,
          pinnedKeys: this.pinnedKeysForLayer(layer, nearTileIds) });
      }
      for (const definition of layer.definitions ?? []) {
        const key = variantKey(definition);
        const id = StylizedVariantResidency.requestId(layer.id, key);
        if (!required.has(key)) {
          if (layer.evict && !this.absent.has(id)) this.failed.delete(id);
          continue;
        }
        if (this.requested.has(id) || this.failed.has(id)) continue;
        this.requested.add(id);
        this.pendingLoads.push({ layer, definition, id, key });
      }
    }
    this.updateRequestPriorities();
    PerfCounters.set('stylizedVariantsPendingLoad', this.pendingLoads.length);
  }

  updateRequestPriorities() {
    const retain = (job) => {
      if (!this.manageRequests && !job.layer.evict) return true;
      if (job.layer.requiredKeys.has(job.key)) return true;
      this.requested.delete(job.id);
      job.cancelled = true;
      this.retireInstall(job);
      return false;
    };
    this.pendingLoads = this.pendingLoads.filter(retain);
    this.pendingApplies = this.pendingApplies.filter(retain);
    if (this.activeApply && !retain(this.activeApply)) this.activeApply = null;
    for (const job of this.inFlightLeases.values()) {
      if (!job.cancelled && retain(job) && job.layer.urgentKeys?.has(job.key)) job.lease.promote('high');
    }
    if (!this.manageRequests) return;
    const urgent = job => Number(job.layer.urgentKeys.has(job.key));
    this.pendingLoads.sort((a, b) => urgent(b) - urgent(a));
  }

  evictOutsideWindow() {
    for (const layer of this.pendingEviction) {
      // An in-progress install has snapshotted the layer's prototype indices.
      if (this.activeApply?.layer === layer) continue;
      this.pendingEviction.delete(layer);
      const installs = this.evictableInstalls.get(layer);
      const keys = [...installs.keys()].filter(key => !layer.requiredKeys.has(key));
      if (!keys.length) continue;
      layer.evict(keys);
      for (const key of keys) {
        layer.releaseLease(installs.get(key));
        installs.delete(key);
        this.requested.delete(StylizedVariantResidency.requestId(layer.id, key));
      }
      PerfCounters.inc('stylizedVariantsEvicted', keys.length);
    }
  }

  retireInstall(job) {
    try {
      job.iterator?.return();
    } catch (error) {
      console.warn(`Stylized variant ${job.definition.scene} cleanup failed.`, error);
    } finally {
      job.lease?.release();
      job.lease = null;
    }
  }

  pumpLoads() {
    const limit = this.isLoading() ? this.loadingConcurrentLoads : this.maxConcurrentLoads;
    while (this.inFlight < limit && this.pendingLoads.length > 0) {
      const job = this.pendingLoads.shift();
      this.inFlight += 1;
      this.inFlightIds.add(job.id);
      const finish = () => {
        this.inFlight -= 1;
        const current = this.inFlightLeases.get(job.id);
        if (!current || current === job) {
          this.inFlightIds.delete(job.id);
          this.inFlightLeases.delete(job.id);
        }
      };
      const fail = error => {
        finish();
        this.retireInstall(job);
        if (this.disposed || job.cancelled) return;
        this.requested.delete(job.id);
        this.failed.add(job.id);
        if (this.absentIsOptional && error?.response?.status === 404) {
          this.absent.add(job.id);
          console.warn(`Stylized variant ${job.definition.scene} is not in this checkout; skipped (see README, Getting the 3D models).`);
          return;
        }
        console.warn(`Stylized variant ${job.definition.scene} failed to load.`, error);
      };
      let ready;
      try {
        if ((this.manageRequests || job.layer.evict) && job.layer.acquireLease) {
          const priority = job.layer.urgentKeys?.has(job.key) ? 'high' : 'low';
          job.lease = job.layer.acquireLease(job.definition.scene, priority);
          this.inFlightLeases.set(job.id, job);
        }
        ready = job.lease?.ready ?? job.layer.acquire(job.definition.scene);
      } catch (error) {
        fail(error);
        continue;
      }
      Promise.resolve(ready).then(
        (scene) => {
          finish();
          if (this.disposed || job.cancelled) {
            this.retireInstall(job);
            return;
          }
          this.pendingApplies.push({ ...job, scene });
        },
        fail,
      );
    }
  }

  pumpApplies(shouldYield = null) {
    let applied = 0;
    // Every frame advances at least one install step (a few ms at most), whatever the
    // shared budget says. The rebuilds that spend that budget first are the ones the
    // next install restarts, so gating the first step too starved a cold load: 62
    // variants took ~5 minutes and scenery never settled.
    let advanced = false;
    const limit = this.isLoading() ? Infinity : this.appliesPerFrame;
    while (applied < limit && (this.activeApply || this.pendingApplies.length > 0)) {
      if (advanced && shouldYield?.()) break;
      advanced = true;
      const job = this.activeApply ?? this.pendingApplies.shift();
      const startedAt = performance.now();
      try {
        if (!this.activeApply) {
          const result = job.layer.apply([{ definition: job.definition, scene: job.scene }]);
          job.iterator = typeof result?.next === 'function' ? result : null;
          job.installed = job.iterator ? null : result;
          this.activeApply = job;
        }
        if (job.iterator) {
          let step;
          do { step = job.iterator.next(); } while (!step.done && !shouldYield?.());
          if (!step.done) break;
          job.installed = step.value;
        }
        const installed = job.installed;
        // Published prototypes can still borrow textures from the acquired scene.
        // The surface now owns this lease until it has disposed those prototypes.
        if (job.lease) {
          job.layer.retainLease?.(job.lease);
          if (job.layer.evict) {
            const installs = this.evictableInstalls.get(job.layer) ?? new Map();
            installs.set(job.key, job.lease);
            this.evictableInstalls.set(job.layer, installs);
          }
          job.lease = null;
        }
        if (Array.isArray(installed)) {
          for (const root of installed) this.terrainView.drawPreparation?.register(root);
        } else this.terrainView.drawPreparation?.discover();
        this.activeApply = null;
        applied += 1;
        PerfCounters.inc('stylizedVariantsApplied');
      } catch (error) {
        this.retireInstall(job);
        this.activeApply = null;
        applied += 1;
        this.requested.delete(job.id);
        this.failed.add(job.id);
        console.warn(`Stylized variant ${job.definition.scene} could not be installed.`, error);
      } finally {
        const elapsedMs = performance.now() - startedAt;
        PerfCounters.inc('stylizedVariantApplySlices');
        PerfCounters.inc('stylizedVariantApplyMs', elapsedMs);
        PerfCounters.set('stylizedVariantApplyMaxMs',
          Math.max(PerfCounters.get('stylizedVariantApplyMaxMs'), elapsedMs));
      }
    }
  }

  /** Whether a layer still has variants to fetch or install. */
  layerPending(layerId) {
    const prefix = `${layerId}|`;
    if (this.activeApply?.layer.id === layerId) return true;
    for (const id of this.inFlightIds) if (id.startsWith(prefix)) return true;
    return this.pendingLoads.some(job => job.layer.id === layerId)
      || this.pendingApplies.some(job => job.layer.id === layerId);
  }

  getLayerState(layerId) {
    const prefix = `${layerId}|`;
    const pending = this.pendingLoads.filter(job => job.layer.id === layerId).length
      + this.pendingApplies.filter(job => job.layer.id === layerId).length
      + Number(this.activeApply?.layer.id === layerId)
      + [...this.inFlightIds].filter(id => id.startsWith(prefix)).length;
    const errors = this.errorIds().filter(id => id.startsWith(prefix));
    const absent = [...this.absent].filter(id => id.startsWith(prefix));
    const layer = this.layers.find(layer => layer.id === layerId);
    return { ready: this.lastScanKey !== null && pending === 0 && errors.length === 0,
      pending, errors, absent, requiredCount: layer?.requiredKeys?.size ?? 0 };
  }

  /** Failures that block readiness: everything failed except models absent from this checkout. */
  errorIds() {
    return [...this.failed].filter(id => !this.absent.has(id));
  }

  getPreparationStatus() {
    // A periodic refresh of the window already scanned is pending only once it queues work: counting it
    // reset readiness every 500 ms under a stationary camera, so settle never saw 60 ready frames (LOD Phase 0B).
    const scanning = Boolean(this.scanJob) && this.scanJob.key !== this.lastScanKey;
    return { pending: this.pendingLoads.length + this.pendingApplies.length + this.inFlight + Number(Boolean(this.activeApply)) + Number(scanning),
      errors: this.errorIds(), absent: [...this.absent] };
  }

  update(now = performance.now(), shouldYield = null) {
    if (this.disposed || !this.terrainView.focusChunkKey) return;
    // Applies come first so a variant that landed during the previous frame is
    // installed before this frame's scan can queue more work behind it.
    if (!this.manageRequests) this.pumpApplies(shouldYield);
    const focus = this.terrainView.focusChunk;
    const predicted = this.predictedFocus;
    const partitionCandidates = partitionVegetationCandidates(this.terrainView);
    const predictionKey = partitionCandidates === null
      ? `${predicted?.chunkX ?? ''}:${predicted?.chunkZ ?? ''}`
      : `wp:${partitionCandidates.map(({ cx, cz }) => `${cx}:${cz}`).sort().join(',')}`;
    const scanKey = `${focus.chunkX}:${focus.chunkZ}:${predictionKey}:${this.biomeAssetPalette?.revision ?? 0}`;
    if (!shouldYield) {
      if (scanKey !== this.lastScanKey || now - this.lastScanAt >= this.rescanIntervalMs) {
        this.lastScanKey = scanKey; this.lastScanAt = now; this.rescan();
      }
    } else {
      if (!this.scanJob && (scanKey !== this.lastScanKey || now - this.lastScanAt >= this.rescanIntervalMs)) {
        this.scanJob = { key: scanKey, iterator: this.rescanJob({ ...focus }, predicted ? { ...predicted } : null, partitionCandidates) };
      }
      if (this.scanJob) {
        // Do not restart a scan on each movement update. Complete it then
        // immediately request the newest window. Under load it still takes a few
        // chunks (a handful of tile reads each) per frame, as pumpApplies always takes
        // a step: one chunk every 4 frames left a cold load ~450 frames (113 chunks at
        // the default radius) from its first request.
        let units = 0;
        while (units < 24 && (units < SCAN_UNITS_UNDER_LOAD || !shouldYield())) {
          units++;
          if (this.scanJob.iterator.next().done) {
            this.lastScanKey = this.scanJob.key;
            this.lastScanAt = now;
            this.scanJob = null;
            break;
          }
        }
      }
    }
    if (this.manageRequests) this.pumpApplies(shouldYield);
    this.evictOutsideWindow();
    this.pumpLoads();
    PerfCounters.set('stylizedVariantsPendingLoad', this.getPreparationStatus().pending);
  }

  dispose() {
    this.disposed = true;
    this.scanJob?.iterator.return();
    this.scanJob = null;
    for (const job of this.inFlightLeases.values()) this.retireInstall(job);
    for (const job of this.pendingApplies) this.retireInstall(job);
    this.inFlightLeases.clear();
    this.evictableInstalls.clear();
    this.pendingEviction.clear();
    this.inFlightIds.clear();
    if (this.activeApply) this.retireInstall(this.activeApply);
    this.activeApply = null;
    this.pendingLoads.length = 0;
    this.pendingApplies.length = 0;
    this.chunkTileCache.clear();
    this.requested.clear();
    this.failed.clear();
    this.absent.clear();
  }
}
