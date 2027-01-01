import { TerrainBakeLabCache } from './TerrainBakeLabCache.js';
import { terrainMaterialRecipeFingerprint } from './TerrainMaterialRecipe.js';
import { PerfCounters } from '../performance/qa/PerfCounters.js';
import { TerrainMaterialBakeCache } from './TerrainMaterialBakeCache.js';
import {
  bakeTerrainMaterialPage,
  captureTerrainMaterialBakeSource,
} from './TerrainMaterialBakeCpu.js';
import { createTerrainMaterialBakeDescriptor } from './TerrainMaterialBakeDescriptor.js';
import { createMeadowGroundPalette } from '../stylized/meadow/meadowGroundPalette.js';
import { createTerrainMaterialFarStyle } from './TerrainMaterialBakeFarColor.js';
import {
  getTerrainMaterialBakeGpuState,
  uploadTerrainMaterialProvisionalFarColor,
} from './TerrainMaterialBakeGpu.js';
import { encodeProvisionalFarColor } from './TerrainProvisionalFarColor.js';
import { terrainBakeMacroSeed } from './TerrainBakeNoise.js';
import { captureTerrainWaterHalo } from './TerrainMaterialWaterHalo.js';
import { terrainBakeSourceBytes } from './TerrainBakeSourceBytes.js';

// About 0.3 ms each at 64 texels: enough to cover a streamed ring within a few frames.
const PROVISIONAL_PER_UPDATE = 4;

function clockNow() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function createSlotState() {
  return {
    chunkKey: null,
    forestFloorKey: null,
    provisionalKey: null,
    pendingKey: null,
    generation: 0,
    retryAt: 0,
    lease: null,
    descriptor: null,
    descriptorClock: null,
    tileHalo: null,
    waterHalo: null,
  };
}

function validForestFloorKey(slot) {
  const key = slot.forestFloorKey;
  return slot.descriptor && typeof key === 'string' && key.startsWith(`${slot.descriptor.key}:`)
    ? key
    : null;
}

function focusDistance(slot, focus) {
  if (!focus || !slot.descriptor) return 0;
  return Math.max(
    Math.abs(slot.descriptor.chunkX - focus.chunkX),
    Math.abs(slot.descriptor.chunkZ - focus.chunkZ),
  );
}

export class TerrainMaterialBakeRuntime {
  constructor({
    terrainView,
    revisionTracker,
    config,
    cache = null,
    bakePage = bakeTerrainMaterialPage,
    chunkWaterHalo = typeof window !== 'undefined'
      && new URLSearchParams(window.location.search).get('terrainChunkWaterHalo') === '1',
    memoizePadNeighbors = typeof window !== 'undefined'
      && new URLSearchParams(window.location.search).get('terrainMemoizePadNeighbors') === '1',
    reuseCellShape = typeof window !== 'undefined'
      && new URLSearchParams(window.location.search).get('terrainReuseCellShape') === '1',
    compactBakeSource = typeof window !== 'undefined'
      && new URLSearchParams(window.location.search).get('terrainCompactBakeSource') === '1',
    skipUniformWaterDistance = typeof window !== 'undefined'
      && new URLSearchParams(window.location.search).get('terrainSkipUniformWaterDistance') === '1',
    onError = (error, context) => console.error('Terrain material bake failed.', context, error),
  }) {
    if (!terrainView || !revisionTracker) {
      throw new Error('Terrain material bake runtime requires terrain view and revision tracker.');
    }
    if (typeof bakePage !== 'function') {
      throw new Error('Terrain material bake runtime baker must be a function.');
    }
    this.terrainView = terrainView;
    this.revisionTracker = revisionTracker;
    this.config = config;
    this.meadowGroundPalette = createMeadowGroundPalette(terrainView.stylizedConfig);
    this.recipeFingerprint=terrainMaterialRecipeFingerprint(config,this.materialStyle());
    this.enabled = Boolean(config?.enabled);
    this.bakePage = bakePage;
    this.chunkWaterHalo = chunkWaterHalo === true;
    this.memoizePadNeighbors = memoizePadNeighbors === true;
    this.reuseCellShape = reuseCellShape === true;
    this.compactBakeSource = compactBakeSource === true && bakePage === bakeTerrainMaterialPage;
    this.skipUniformWaterDistance = skipUniformWaterDistance === true;
    this.onError = onError;
    this.cache = this.enabled
      ? cache ?? new TerrainMaterialBakeCache({
        config,
        onError: (error, context) => this.reportError(error, context),
      })
      : null;
    this.states = new Map();
    this.residentPages = new Map();
    this.disposed = false;
    if (this.enabled) {
      terrainView.materialBakeRuntime = this;
      for (const slot of terrainView.slots) {
        slot.materialBake = null;
        slot.materialBakeStale = false;
      }
    }
  }

  reportError(error, context) {
    try {
      this.onError?.(error, context);
    } catch {
      // Diagnostics must not break material-cache lifecycle guarantees.
    }
  }

  worldSeed() {
    const seed = this.terrainView.worldStore.generator?.toMetadata?.().seed;
    return Number.isSafeInteger(seed) ? seed : 0;
  }

  materialStyle() {
    const style = this.terrainView.stylizedConfig;
    return {
      grassBottomColor: style?.color?.bottom ?? '#ffffff',
      grassBrightness: Number(style?.color?.brightness) || 1,
      ...(this.meadowGroundPalette ? { meadowGroundColors: this.meadowGroundPalette.far } : {}),
      dirtColor: style?.dirt?.color ?? '#808080',
      forestColor: style?.trees?.forestFloor?.groundCoreColor ?? '#3b5233',
    };
  }

  waterHaloRadius() {
    return Math.ceil(Math.max(
      Number(this.config.classification?.shorelineRadiusCells) || 0,
      Number(this.config.classification?.wetnessRadiusCells) || 0,
    ));
  }

  waterHaloChunkRadius() {
    return Math.ceil(this.waterHaloRadius() / this.terrainView.chunkSize);
  }

  stateFor(slot) {
    let state = this.states.get(slot.slotIndex);
    if (!state) {
      state = createSlotState();
      this.states.set(slot.slotIndex, state);
    }
    return state;
  }

  clearLease(slot, state) {
    state.lease?.release();
    state.lease = null;
    slot.materialBake = null;
    slot.materialBakeStale = false;
  }

  resetStateForChunk(slot, state) {
    state.generation += 1;
    this.clearLease(slot, state);
    state.chunkKey = slot.descriptor?.key ?? null;
    state.forestFloorKey = validForestFloorKey(slot);
    state.provisionalKey = null;
    state.pendingKey = null;
    state.retryAt = 0;
    state.descriptor = null;
  }

  syncCanopyRevision(slot, state) {
    const key = validForestFloorKey(slot);
    if (state.forestFloorKey === key) return;
    state.forestFloorKey = key;
    this.revisionTracker.touchMaterialField(
      slot.descriptor.chunkX,
      slot.descriptor.chunkZ,
      'canopy',
    );
  }

  descriptorFor(slot) {
    const { chunkX, chunkZ } = slot.descriptor;
    const state = this.stateFor(slot);
    const clock = this.revisionTracker.materialClock;
    const tileHalo = this.terrainView.surfaceMaskChunkRadius ?? 0;
    const waterHalo = this.waterHaloChunkRadius();
    const cached = state.descriptor;
    if (cached && cached.chunkX === chunkX && cached.chunkZ === chunkZ
        && state.descriptorClock === clock && cached.quality === this.config.quality
        && cached.recipe === this.recipeFingerprint
        && state.tileHalo === tileHalo && state.waterHalo === waterHalo) return cached;
    state.descriptor = createTerrainMaterialBakeDescriptor({
      chunkX,
      chunkZ,
      quality: this.config.quality,
      recipe: this.recipeFingerprint,
      revisions: this.revisionTracker.materialRevisionsFor(chunkX, chunkZ, {
        tileHalo,
        waterHalo,
      }),
    });
    state.descriptorClock = clock;
    state.tileHalo = tileHalo;
    state.waterHalo = waterHalo;
    return state.descriptor;
  }

  rebuildResidentPageIndex() {
    this.residentPages.clear();
    for (const slot of this.terrainView.slots) {
      if (slot.descriptor && slot.page && slot.mesh.visible) {
        this.residentPages.set(slot.descriptor.key, slot.page);
      }
    }
  }

  hasWaterHaloPages(slot, radius) {
    const chunkSize = this.terrainView.chunkSize;
    const minX = Math.floor((slot.page.originX - radius) / chunkSize);
    const maxX = Math.floor((slot.page.originX + chunkSize - 1 + radius) / chunkSize);
    const minZ = Math.floor((slot.page.originZ - radius) / chunkSize);
    const maxZ = Math.floor((slot.page.originZ + chunkSize - 1 + radius) / chunkSize);
    for (let chunkZ = minZ; chunkZ <= maxZ; chunkZ += 1) {
      for (let chunkX = minX; chunkX <= maxX; chunkX += 1) {
        if (!this.residentPages.has(`${chunkX}:${chunkZ}`)) return false;
      }
    }
    return true;
  }

  captureWaterHalo(slot) {
    const radius = this.waterHaloRadius();
    if (radius <= 0) return null;
    if (!this.hasWaterHaloPages(slot, radius)) return null;

    const chunkSize = this.terrainView.chunkSize;
    if (this.chunkWaterHalo) return captureTerrainWaterHalo({
      originX: slot.page.originX, originZ: slot.page.originZ, chunkSize, radius,
      pageAt: (x, z) => this.residentPages.get(`${x}:${z}`),
    });
    const size = chunkSize + radius * 2;
    const pixels = new Uint8Array(size * size);
    for (let z = 0; z < size; z += 1) {
      const worldZ = slot.page.originZ + z - radius;
      const chunkZ = Math.floor(worldZ / chunkSize);
      const localZ = worldZ - chunkZ * chunkSize;
      for (let x = 0; x < size; x += 1) {
        const worldX = slot.page.originX + x - radius;
        const chunkX = Math.floor(worldX / chunkSize);
        const localX = worldX - chunkX * chunkSize;
        const page = this.residentPages.get(`${chunkX}:${chunkZ}`);
        pixels[z * size + x] = page.surfaceMaskPixels[
          (localZ * chunkSize + localX) * 4 + 2
        ];
      }
    }
    return { pixels, size, radius };
  }

  captureSource(slot) {
    const radius = this.waterHaloRadius();
    const haloStarted = clockNow();
    const halo = this.captureWaterHalo(slot);
    PerfCounters.inc('terrainMaterialBakeWaterHaloCpuMs', clockNow() - haloStarted);
    if (radius > 0 && !halo) return null;
    const hasCanopy = Boolean(validForestFloorKey(slot));
    return captureTerrainMaterialBakeSource({
      page: slot.page,
      chunkSize: this.terrainView.chunkSize,
      // The neighbours' border cells, so both sides bake the same values on a shared edge.
      pageAt: (chunkX, chunkZ) => this.residentPages.get(`${chunkX}:${chunkZ}`) ?? null,
      memoizeNeighbors: this.memoizePadNeighbors,
      compactSource: this.compactBakeSource,
      canopyPixels: hasCanopy ? slot.forestFloorPixels : null,
      canopySize: hasCanopy ? slot.forestFloorSize : 0,
      waterHaloPixels: halo?.pixels ?? null,
      waterHaloSize: halo?.size ?? 0,
      waterHaloRadius: halo?.radius ?? 0,
    });
  }

  prepareSlot(slot, state) {
    if (state.chunkKey !== slot.descriptor.key) this.resetStateForChunk(slot, state);
    this.syncCanopyRevision(slot, state);
    const descriptor = this.descriptorFor(slot);
    if (state.lease && state.lease.descriptor.key !== descriptor.key) {
      slot.materialBakeStale = true;
    }
    return descriptor;
  }

  installLease(slot, state, lease, generation) {
    if (this.disposed
        || generation !== state.generation
        || slot.descriptor?.key !== state.chunkKey) {
      lease.release();
      return false;
    }
    this.clearLease(slot, state);
    state.lease = lease;
    slot.materialBake = lease.value;
    slot.materialBakeStale = lease.stale;
    return true;
  }

  retryLater(state, descriptor, error) {
    state.pendingKey = null;
    state.retryAt = clockNow() + this.config.build.retryDelayMs;
    this.reportError(error, { operation: 'bake', descriptor });
  }

  waitForFresh(slot, state, descriptor, generation) {
    void this.cache.whenResident(descriptor)
      .then((resident) => {
        if (this.disposed
            || generation !== state.generation
            || slot.descriptor?.key !== state.chunkKey) {
          return;
        }
        state.pendingKey = null;
        state.retryAt = resident ? 0 : clockNow() + this.config.build.retryDelayMs;
      })
      .catch((error) => {
        if (!this.disposed && generation === state.generation) {
          this.retryLater(state, descriptor, error);
        }
      });
  }

  requestSlot(slot, state, descriptor) {
    const resident = this.cache.isResident(descriptor);
    let source = null;
    if (!resident) {
      const started = clockNow();
      source = this.captureSource(slot);
      PerfCounters.inc('terrainMaterialBakeSourceCaptureCpuMs', clockNow() - started);
      PerfCounters.inc('terrainMaterialBakeSourceCaptureAttempts');
      if (source) PerfCounters.inc('terrainMaterialBakeSourceCaptureBytes', terrainBakeSourceBytes(source));
      if (!source) {
        PerfCounters.inc('terrainMaterialBakeSourceCaptureDeferred');
        return false;
      }
    }
    const generation = state.generation + 1;
    state.generation = generation;
    state.pendingKey = descriptor.key;
    const build = async () => {
      const request = {
        source,
        descriptor,
        config: this.config,
        chunkSize: this.terrainView.chunkSize,
        tileSize: this.terrainView.worldStore.tileSize,
        worldSeed: this.worldSeed(),
        materialStyle: this.materialStyle(),
        reuseCellShape: this.reuseCellShape,
        skipUniformWaterDistance: this.skipUniformWaterDistance,
      };
      const worker = this.terrainView.worldStore.chunkWorker;
      const offThread = worker?.workerCount > 0 && this.bakePage === bakeTerrainMaterialPage;
      const bake = () => worker && this.bakePage === bakeTerrainMaterialPage
        ? worker.request(descriptor.chunkX, descriptor.chunkZ,
          { priority: 200 + focusDistance(slot, this.terrainView.focusChunk), materialBakeRequest: request })
        : this.bakePage(request);
      const result = this.labCache && this.bakePage === bakeTerrainMaterialPage
        ? await this.labCache.build(request, bake)
        : await bake();
      PerfCounters.inc(offThread ? 'terrainMaterialBakeWorkerWallMs' : 'terrainMaterialBakeCpuMs', result.value.durationMs ?? 0);
      if (Number.isFinite(result.value.shapeEvaluations)) {
        PerfCounters.inc('terrainMaterialBakeShapeEvaluations', result.value.shapeEvaluations);
        PerfCounters.inc('terrainMaterialBakeShapeReusedTexels', result.value.shapeReusedTexels);
      }
      if (Number.isFinite(result.value.waterDistanceSkippedRelaxationCells)) {
        PerfCounters.inc('terrainMaterialBakeWaterDistanceSkippedCells', result.value.waterDistanceSkippedRelaxationCells);
      }
      return result;
    };

    void this.cache.acquire(descriptor, build)
      .then((lease) => {
        if (!this.installLease(slot, state, lease, generation)) return;
        if (lease.stale) {
          this.waitForFresh(slot, state, descriptor, generation);
          return;
        }
        state.pendingKey = null;
        state.retryAt = 0;
      })
      .catch((error) => {
        if (!this.disposed && generation === state.generation) {
          this.retryLater(state, descriptor, error);
        }
      });
    return true;
  }

  publishCounters() {
    const stats = this.cache.getStats();
    PerfCounters.set('terrainMaterialBakeChunkWaterHalo', Number(this.chunkWaterHalo));
    PerfCounters.set('terrainMaterialBakeMemoizePadNeighbors', Number(this.memoizePadNeighbors));
    PerfCounters.set('terrainMaterialBakeReuseCellShape', Number(this.reuseCellShape));
    PerfCounters.set('terrainMaterialBakeCompactSource', Number(this.compactBakeSource));
    PerfCounters.set('terrainMaterialBakeSkipUniformWaterDistance', Number(this.skipUniformWaterDistance));
    PerfCounters.set('terrainMaterialBakeEntries', stats.entries);
    PerfCounters.set('terrainMaterialBakeResidentBytes', stats.residentBytes);
    PerfCounters.set('terrainMaterialBakeRetiredBytes', stats.retiredBytes ?? 0);
    PerfCounters.set('terrainMaterialBakeInFlight', stats.inFlight);
    PerfCounters.set('terrainMaterialBakeActiveLeases', stats.activeLeases);
    PerfCounters.set('terrainMaterialBakeHits', stats.hits);
    PerfCounters.set('terrainMaterialBakeMisses', stats.misses);
    PerfCounters.set('terrainMaterialBakeBuildsCompleted', stats.buildsCompleted ?? 0);
    PerfCounters.set('terrainMaterialBakeEvictions', stats.evictions ?? 0);
    PerfCounters.set('terrainMaterialBakeDisposals', stats.disposals ?? 0);
    PerfCounters.set('terrainMaterialBakeBuildFailures', stats.buildFailures);
  }

  update(shouldYield = null) {
    if (!this.enabled || this.disposed) return;
    const now = clockNow();
    const activeSlotIndexes = new Set();
    const candidates = [];
    const provisional = [];
    this.rebuildResidentPageIndex();

    for (const slot of this.terrainView.slots) {
      const state = this.stateFor(slot);
      activeSlotIndexes.add(slot.slotIndex);
      if (!slot.descriptor || !slot.page || !slot.mesh.visible) {
        if (state.chunkKey !== null || state.lease) this.resetStateForChunk(slot, state);
        continue;
      }
      const descriptor = this.prepareSlot(slot, state);
      if (this.needsProvisional(slot, state)) provisional.push(slot);
      if (state.lease?.descriptor.key === descriptor.key && !state.lease.stale) continue;
      if (state.pendingKey === descriptor.key || now < state.retryAt) continue;
      candidates.push({ slot, state, descriptor });
    }
    for (const [slotIndex, state] of this.states) {
      if (activeSlotIndexes.has(slotIndex)) continue;
      state.lease?.release();
      this.states.delete(slotIndex);
    }

    this.publishProvisional(provisional);
    candidates.sort((left, right) => (
      focusDistance(left.slot, this.terrainView.focusChunk)
      - focusDistance(right.slot, this.terrainView.focusChunk)
      || left.slot.slotIndex - right.slot.slotIndex
    ));
    let available = Math.max(0, this.config.build.maxConcurrent - this.cache.getStats().inFlight);
    for (const candidate of candidates) {
      if (available <= 0 || shouldYield?.()) break;
      if (this.requestSlot(candidate.slot, candidate.state, candidate.descriptor)) {
        available -= 1;
      }
    }
    this.publishCounters();
  }

  // Compared by parts: a slot descriptor key runs to kilobytes, too long to join every frame.
  provisionalKey(slot) {
    return { chunk: slot.descriptor.key, revision: slot.pageRevision, canopy: validForestFloorKey(slot) };
  }

  /** An unpublished slot whose farColor does not yet hold this page's provisional colour. */
  needsProvisional(slot, state) {
    const gpu = getTerrainMaterialBakeGpuState(slot.mesh);
    if (!gpu || gpu.disposed || gpu.ready.value >= 0.5) return false;
    const key = state.provisionalKey;
    return !key || key.chunk !== slot.descriptor.key || key.revision !== slot.pageRevision
      || key.canopy !== validForestFloorKey(slot);
  }

  publishProvisional(slots) {
    if (slots.length === 0) return;
    this.farStyle ??= createTerrainMaterialFarStyle(this.materialStyle(), this.config.render,
      this.config.families?.substrates, this.config.classification?.glacierCover);
    if (!this.farStyle) return;
    slots.sort((left, right) => focusDistance(left, this.terrainView.focusChunk)
      - focusDistance(right, this.terrainView.focusChunk));
    for (const slot of slots.slice(0, PROVISIONAL_PER_UPDATE)) {
      const gpu = getTerrainMaterialBakeGpuState(slot.mesh);
      const hasCanopy = Boolean(validForestFloorKey(slot));
      try {
        const pixels = encodeProvisionalFarColor({
          page: slot.page,
          chunkSize: this.terrainView.chunkSize,
          resolution: gpu.resolution,
          style: this.farStyle,
          macro: this.config.macro,
          canopyPixels: hasCanopy ? slot.forestFloorPixels : null,
          canopySize: hasCanopy ? slot.forestFloorSize : 0,
          snow: {
            classification: this.config.classification, tileSize: this.terrainView.worldStore.tileSize,
            macroSeed: terrainBakeMacroSeed(this.config.macro.seedOffset, this.worldSeed()),
          },
        });
        uploadTerrainMaterialProvisionalFarColor(slot.mesh, pixels);
        this.stateFor(slot).provisionalKey = this.provisionalKey(slot);
      } catch (error) {
        // The raw map colour stays as the fallback; the bake still replaces it.
        this.stateFor(slot).provisionalKey = this.provisionalKey(slot);
        this.reportError(error, { operation: 'provisional', descriptor: slot.descriptor });
      }
    }
  }

  configureLabCache(transport) {
    if (this.disposed || !this.enabled || this.bakePage !== bakeTerrainMaterialPage) return false;
    this.labCache?.dispose();
    this.labCache = new TerrainBakeLabCache(transport);
    return true;
  }

  getStats() {
    return this.cache?.getStats() ?? Object.freeze({
      entries: 0,
      residentBytes: 0,
      activeLeases: 0,
      inFlight: 0,
    });
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.labCache?.dispose();
    this.labCache = null;
    for (const [slotIndex, state] of this.states) {
      state.generation += 1;
      state.lease?.release();
      const slot = this.terrainView.slots[slotIndex];
      if (slot) {
        slot.materialBake = null;
        slot.materialBakeStale = false;
      }
    }
    this.states.clear();
    this.residentPages.clear();
    this.cache?.dispose();
    if (this.terrainView.materialBakeRuntime === this) {
      this.terrainView.materialBakeRuntime = null;
    }
  }
}
