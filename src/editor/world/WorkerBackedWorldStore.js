import { InfiniteWorldStore } from './InfiniteWorldStore.js';
import { normalizeForestEditDocument } from '../forest/ForestEditDocument.js';
import {
  PERF_COUNTER_WATER_GENERATION_MS,
  PerfCounters,
} from '../performance/qa/PerfCounters.js';
import {
  decodeChunkDocument,
  encodeChunkDocument,
} from './ChunkDocumentCodec.js';
import {
  createSurfaceMaskConfig,
  getSurfaceMaskSearchRadius,
} from './ChunkRenderPixels.js';
import { assertCompatibleWaterDomainMetadata } from '../water/WaterConfig.js';
import { seaDiffractionTileHalo } from '../water/SeaDiffraction.js';
import { verticesUnder } from './HeightVertices.js';
import { chunkKey } from './WorldCoordinates.js';
import { INFINITE_WORLD_FORMAT_VERSION } from './worldConstants.js';
import { TerrainPageCodec } from '../../cache/TerrainPageCodec.js';
import { createTerrainPageCacheKey } from '../../cache/TerrainPageRecipe.js';

const MAX_TILE_ID = 255;
const EDIT_QUIET_PERIOD_MS = 50;
// After the placement pages round the player (100 and up, by distance), before texture bakes (200 and up).
const FAR_HEIGHT_PRIORITY = 110;
const PAGE_BUFFER_FIELDS = [
  'tiles',
  'heights',
  'tilePixels',
  'surfaceMaskPixels',
  'waterFieldPixels',
  'waterFlowPixels',
  'waterAppearancePixels',
];

function pageArrayBytes(page) {
  if (!page || typeof page !== 'object') return 0;
  let bytes = 0;
  for (const field of PAGE_BUFFER_FIELDS) {
    const array = page[field];
    if (ArrayBuffer.isView(array)) bytes += array.byteLength;
  }
  return bytes;
}

function recordWaterGeneration(page, durationMs) {
  page.timings = {
    ...(page.timings ?? {}),
    waterGenerationMs: durationMs,
  };
  page.waterGenerationRecorded = true;
  PerfCounters.inc(PERF_COUNTER_WATER_GENERATION_MS, durationMs);
  PerfCounters.set('waterGeneration', durationMs);
}

function assertGeneratorMetadata(actual, expected) {
  const fields = ['seed', 'version', 'heightScale', 'seaLevel'];
  for (const field of fields) {
    if (actual?.[field] !== expected[field]) {
      throw new Error(`World generator ${field} does not match the active editor configuration.`);
    }
  }
  assertCompatibleWaterDomainMetadata(actual, expected);
}

function decodeAndValidateChunks(chunks, chunkSize, vertexSize) {
  if (!Array.isArray(chunks)) {
    throw new Error('Infinite world chunks must be an array.');
  }
  const tileCount = chunkSize ** 2;
  const heightCount = vertexSize ** 2;

  return chunks.map((chunk) => {
    const decoded = decodeChunkDocument(chunk, chunkSize);
    if (!Number.isSafeInteger(decoded.x) || !Number.isSafeInteger(decoded.z)) {
      throw new Error('Infinite world chunk coordinates must be safe integers.');
    }
    if (!Array.isArray(decoded.tiles) || !Array.isArray(decoded.heights)) {
      throw new Error('Infinite world chunk overrides must be arrays.');
    }

    for (const entry of decoded.tiles) {
      if (!Array.isArray(entry) || entry.length < 2) {
        throw new Error('Infinite world tile override must be an [index, value] pair.');
      }
      const [index, value] = entry;
      if (!Number.isInteger(index) || index < 0 || index >= tileCount) {
        throw new Error('Infinite world tile override index is invalid.');
      }
      if (!Number.isInteger(value) || value < 0 || value > MAX_TILE_ID) {
        throw new Error('Infinite world tile override value must be an unsigned byte.');
      }
    }

    for (const entry of decoded.heights) {
      if (!Array.isArray(entry) || entry.length < 2) {
        throw new Error('Infinite world height override must be an [index, value] pair.');
      }
      const [index, value] = entry;
      if (!Number.isInteger(index) || index < 0 || index >= heightCount || !Number.isFinite(value)) {
        throw new Error('Infinite world height override is invalid.');
      }
    }
    return decoded;
  });
}

function assertWorkerPage(page, chunkX, chunkZ, chunkSize) {
  const expectedKey = chunkKey(chunkX, chunkZ);
  const expectedOriginX = chunkX * chunkSize;
  const expectedOriginZ = chunkZ * chunkSize;
  const vertexSize = chunkSize + 1;
  if (!page || typeof page !== 'object'
      || page.key !== expectedKey
      || page.chunkX !== chunkX
      || page.chunkZ !== chunkZ
      || page.originX !== expectedOriginX
      || page.originZ !== expectedOriginZ) {
    throw new Error(`World chunk worker returned mismatched page metadata for ${expectedKey}.`);
  }
  if (!(page.tiles instanceof Uint8Array) || page.tiles.length !== chunkSize ** 2) {
    throw new Error(`World chunk worker returned invalid tile data for ${expectedKey}.`);
  }
  if (!(page.heights instanceof Float32Array) || page.heights.length !== vertexSize ** 2) {
    throw new Error(`World chunk worker returned invalid height data for ${expectedKey}.`);
  }
}

function createCancelledRequestError(message) {
  const error = new Error(message);
  error.cancelled = true;
  return error;
}

export class WorkerBackedWorldStore extends InfiniteWorldStore {
  constructor({
    chunkWorker,
    surfaceMaskConfig = null,
    contentProvider = null,
    derivedCache = null,
    ...options
  }) {
    super(options);
    this.chunkWorker = chunkWorker;
    this.contentProvider = contentProvider;
    this.derivedCache = derivedCache;
    this.surfaceMaskConfig = surfaceMaskConfig ?? createSurfaceMaskConfig(null);
    this.pendingChunks = new Map();
    this.pendingRequests = new Map();
    this.pendingRetainedBytes = 0;
    this.baseTerrainRevision = 0;
    this.worldStateEpoch = 0;
    this.disposed = false;
    this.renderPagesPreparedInWorker = true;
  }

  restoreBaseTerrainState(baseTerrain, generator) {
    this.baseTerrain = baseTerrain;
    this.generator = generator;
    this.cache.clear();
    this.generatedTileBlocks.clear();
    this.generatedHeightBlocks.clear();
    this.lastTileBlock = null;
    this.lastHeightBlock = null;
  }

  setBaseTerrain(baseTerrain) {
    const previousBaseTerrain = this.baseTerrain;
    const previousGenerator = this.generator;
    const previousRevision = this.baseTerrainRevision ?? 0;
    super.setBaseTerrain(baseTerrain);
    try {
      this.chunkWorker.setBaseTerrain?.(this.baseTerrain);
    } catch (error) {
      this.restoreBaseTerrainState(previousBaseTerrain, previousGenerator);
      try {
        this.chunkWorker.setBaseTerrain?.(previousBaseTerrain);
        this.baseTerrainRevision = previousRevision;
      } catch (rollbackError) {
        this.baseTerrainRevision = previousRevision + 1;
        this.cancelAllPending('World chunk request superseded by a base terrain change.');
        throw new AggregateError(
          [error, rollbackError],
          'World base terrain configuration failed and worker rollback was incomplete.',
        );
      }
      throw error;
    }
    this.baseTerrainRevision = previousRevision + 1;
    this.cancelAllPending('World chunk request superseded by a base terrain change.');
  }

  updatePendingRetainedBytes(entry, nextBytes) {
    const delta = nextBytes - entry.retainedBytes;
    if (delta === 0) return;
    entry.retainedBytes = nextBytes;
    this.pendingRetainedBytes = Math.max(0, this.pendingRetainedBytes + delta);
    PerfCounters.set('worldPendingRequestRetainedBytes', this.pendingRetainedBytes);
  }

  cancelAllPending(message = 'World chunk request cancelled.') {
    const entries = [...this.pendingRequests.values()];
    this.pendingRequests.clear();
    this.pendingChunks.clear();
    for (const entry of entries) entry.cancel(message);
  }

  get coastalTileHalo() {
    const shore = this.generator.waterTerrainModel?.oceanDistance;
    // The water field samples one cell beyond the page; the transform has its own two-cell margin.
    return Math.max(shore ? shore.maxDistanceCells + 3 : 0,
      seaDiffractionTileHalo(this.chunkWorker.seaDiffractionConfig, this.tileSize));
  }

  pageEditState(chunkX, chunkZ) {
    const radius = Math.max(2, getSurfaceMaskSearchRadius(this.surfaceMaskConfig.blendCells, this.tileSize));
    const tileRadius = Math.max(radius, this.coastalTileHalo);
    const bounds = margin => [chunkX * this.chunkSize - margin, (chunkX + 1) * this.chunkSize + margin,
      chunkZ * this.chunkSize - margin, (chunkZ + 1) * this.chunkSize + margin];
    const heightBounds = bounds(radius);
    const tileBounds = tileRadius === radius ? heightBounds : bounds(tileRadius);
    return {
      tiles: this.tileOverrides,
      heights: this.heightOverrides,
      tileVersion: this.tileOverrides.signature(...tileBounds),
      heightVersion: this.heightOverrides.signature(...heightBounds),
      tileBounds,
      heightBounds,
    };
  }

  pageEditsMatch(state, chunkX, chunkZ) {
    if (!state) return false;
    const current = this.pageEditState(chunkX, chunkZ);
    return state.tiles === current.tiles && state.heights === current.heights
      && state.tileVersion === current.tileVersion && state.heightVersion === current.heightVersion;
  }

  /**
   * Has a worker generate the ground under canonical x, z pairs, so that sampling them next is only a lookup.
   * @returns {Promise<{ generateMs: number } | null>} null when it could not: sampling then generates as ever
   */
  async prepareHeights(points) {
    const generator = this.generator;
    const vertices = verticesUnder(points, this.tileSize, this.missingGeneratedHeight());
    if (vertices.length === 0) return { generateMs: 0 };
    try {
      const { heights, generateMs } = await this.chunkWorker.request(null, null,
        { priority: FAR_HEIGHT_PRIORITY, heightVertices: vertices });
      if (this.disposed || generator !== this.generator || heights.length * 2 !== vertices.length) return null;
      this.installGeneratedHeights(vertices, heights);
      return { generateMs };
    } catch {
      return null;
    }
  }

  async requestWorkerPage(chunkX, chunkZ, priority, retriesRemaining = 1, isCancelled = () => false) {
    const epoch = this.worldStateEpoch;
    const baseRevision = this.baseTerrainRevision;
    const assertCurrent = () => {
      if (isCancelled() || this.disposed || epoch !== this.worldStateEpoch || baseRevision !== this.baseTerrainRevision) {
        throw createCancelledRequestError('World chunk request superseded by a world change or store disposal.');
      }
    };
    let coalesce = false;
    for (;;) {
      assertCurrent();
      // One pending promise owns this chunk. Wait for a quiet local revision
      // before replacing an obsolete result; unrelated edits do not delay it.
      if (coalesce) {
        let state;
        do {
          state = this.pageEditState(chunkX, chunkZ);
          await new Promise(resolve => setTimeout(resolve, EDIT_QUIET_PERIOD_MS));
          assertCurrent();
        } while (!this.pageEditsMatch(state, chunkX, chunkZ));
      }
      try {
        const editState = this.pageEditState(chunkX, chunkZ);
        const terrainOverrides = {
          tiles: editState.tiles.entriesInRect(...editState.tileBounds),
          heights: editState.heights.entriesInRect(...editState.heightBounds),
        };

        let cacheKey = null;
        if (this.derivedCache?.enabled) {
          try {
            cacheKey = await createTerrainPageCacheKey({
              generatorMetadata: this.generator.toMetadata(),
              baseTerrain: this.baseTerrain,
              chunkX,
              chunkZ,
              chunkSize: this.chunkSize,
              tileSize: this.tileSize,
              surfaceMaskConfig: this.surfaceMaskConfig,
              seaDiffractionConfig: this.chunkWorker?.seaDiffractionConfig ?? null,
              vegetationScatterConfig: this.chunkWorker?.vegetationScatterConfig ?? null,
              terrainOverrides,
            });
            assertCurrent();
            const cachedPage = await this.derivedCache.get(cacheKey, TerrainPageCodec);
            assertCurrent();
            if (cachedPage) {
              if (this.pageEditsMatch(editState, chunkX, chunkZ)) {
                return { ...cachedPage, editState };
              }
              this.derivedCache.metrics?.recordStaleRejected(cacheKey.domain);
              coalesce = true;
              continue;
            }
          } catch (cacheError) {
            if (cacheError?.cancelled) throw cacheError;
            cacheKey = null;
          }
        }

        const genStartedAt = performance.now();
        const page = await this.chunkWorker.request(chunkX, chunkZ, { priority, terrainOverrides });
        const generateMs = performance.now() - genStartedAt;
        assertCurrent();
        if (this.pageEditsMatch(editState, chunkX, chunkZ)) {
          if (cacheKey && this.derivedCache?.enabled) {
            this.derivedCache.metrics?.recordGenerate(cacheKey.domain, generateMs);
            this.derivedCache.putAsync(cacheKey, page, TerrainPageCodec, {
              generateMs,
              speculative: Number.isFinite(priority) && priority >= 4,
            });
          }
          return { ...page, editState };
        }
        if (cacheKey && this.derivedCache?.enabled) {
          this.derivedCache.metrics?.recordStaleRejected(cacheKey.domain);
        }
        coalesce = true;
      } catch (error) {
        assertCurrent();
        if (!error?.retryable || retriesRemaining <= 0) throw error;
        retriesRemaining--;
      }
    }
  }

  requestChunk(chunkX, chunkZ, { priority = 0 } = {}) {
    if (this.disposed) {
      return Promise.reject(createCancelledRequestError('World chunk request rejected after store disposal.'));
    }

    const key = chunkKey(chunkX, chunkZ);
    const cached = this.cache.get(key);
    if (cached && !cached.renderPixelsDirty
        && this.pageEditsMatch(cached.editState, chunkX, chunkZ)) {
      this.clock += 1;
      cached.lastUsed = this.clock;
      return Promise.resolve(cached);
    }
    const pending = this.pendingChunks.get(key);
    if (pending) {
      this.chunkWorker.reprioritize?.(chunkX, chunkZ, priority);
      return pending;
    }

    const sourceRevision = this.baseTerrainRevision;
    const sourceEpoch = this.worldStateEpoch;
    let resolveRequest;
    let rejectRequest;
    const request = new Promise((resolve, reject) => {
      resolveRequest = resolve;
      rejectRequest = reject;
    });

    const isStale = () => this.disposed
      || sourceRevision !== this.baseTerrainRevision
      || sourceEpoch !== this.worldStateEpoch;

    const cleanup = () => {
      this.updatePendingRetainedBytes(entry, 0);
      entry.page = null;
      entry.content = null;
      if (this.pendingChunks.get(key) === request) this.pendingChunks.delete(key);
      if (this.pendingRequests.get(key) === entry) this.pendingRequests.delete(key);
    };

    const entry = {
      key,
      chunkX,
      chunkZ,
      page: null,
      hasPage: false,
      content: null,
      hasContent: false,
      retainedBytes: 0,
      settled: false,
      completing: false,
      cancel: (message = 'World chunk request cancelled.') => {
        if (entry.settled) return false;
        entry.settled = true;
        cleanup();
        this.chunkWorker.cancel?.(chunkX, chunkZ);
        rejectRequest(createCancelledRequestError(message));
        return true;
      },
    };

    const fail = (error) => {
      if (entry.settled) return;
      entry.settled = true;
      cleanup();
      rejectRequest(error);
    };

    const tryComplete = async () => {
      if (entry.settled || entry.completing || !entry.hasPage || !entry.hasContent) return;
      entry.completing = true;
      let page = entry.page;
      const content = entry.content;
      entry.page = null;
      entry.content = null;
      this.updatePendingRetainedBytes(entry, 0);
      try {
        if (this.disposed) {
          fail(createCancelledRequestError('World chunk request cancelled by store disposal.'));
          return;
        }
        if (sourceRevision !== this.baseTerrainRevision || sourceEpoch !== this.worldStateEpoch) {
          fail(createCancelledRequestError('World chunk request superseded by a base terrain change.'));
          return;
        }
        if (!this.pageEditsMatch(page.editState, chunkX, chunkZ)) {
          page = null;
          page = await this.requestWorkerPage(chunkX, chunkZ, priority, 1, () => entry.settled);
          if (entry.settled) return;
          if (isStale()) {
            fail(createCancelledRequestError('World chunk request superseded by a world change.'));
            return;
          }
        }
        assertWorkerPage(page, chunkX, chunkZ, this.chunkSize);
        const completed = this.completeWorkerPage({
          ...page,
          ...(content ? { content } : {}),
        });
        if (entry.settled) return;
        entry.settled = true;
        cleanup();
        resolveRequest(completed);
      } catch (error) {
        fail(error);
      }
    };

    this.pendingChunks.set(key, request);
    this.pendingRequests.set(key, entry);

    Promise.resolve()
      .then(() => {
        if (entry.settled) return null;
        return this.requestWorkerPage(chunkX, chunkZ, priority, 1, () => entry.settled);
      })
      .then((page) => {
        if (entry.settled) return;
        if (isStale()) {
          entry.cancel(this.disposed
            ? 'World chunk request cancelled by store disposal.'
            : 'World chunk request superseded by a base terrain change.');
          return;
        }
        entry.page = page;
        entry.hasPage = true;
        if (!entry.hasContent) {
          this.updatePendingRetainedBytes(entry, pageArrayBytes(page));
        }
        tryComplete();
      }, fail);

    Promise.resolve()
      .then(() => {
        if (entry.settled) return null;
        if (this.disposed) {
          throw createCancelledRequestError('World chunk request cancelled by store disposal.');
        }
        return this.contentProvider
          ? this.contentProvider.getChunk(this.getContentWorldId(), chunkX, chunkZ)
          : null;
      })
      .then((content) => {
        if (entry.settled) return;
        if (isStale()) {
          entry.cancel(this.disposed
            ? 'World chunk request cancelled by store disposal.'
            : 'World chunk request superseded by a base terrain change.');
          return;
        }
        entry.content = content;
        entry.hasContent = true;
        tryComplete();
      }, fail);

    return request;
  }

  getContentWorldId() {
    return String(
      this.baseTerrain?.source?.mapId
      ?? this.baseTerrain?.source?.seed
      ?? `seed-${this.generator.toMetadata().seed}`,
    );
  }

  reprioritizePendingChunks(scoreChunk) {
    if (this.disposed || typeof scoreChunk !== 'function') return 0;
    return this.chunkWorker?.reprioritizeQueuedChunks?.(scoreChunk) ?? 0;
  }

  cancelChunk(chunkX, chunkZ) {
    const entry = this.pendingRequests.get(chunkKey(chunkX, chunkZ));
    if (entry) return entry.cancel('World chunk request cancelled.');
    return this.chunkWorker.cancel?.(chunkX, chunkZ) ?? false;
  }

  refreshPageRenderPixels(page) {
    // Compatibility entry point stays asynchronous: render fields belong to the worker.
    page.renderPixelsDirty = true;
    return this.requestChunk(page.chunkX, page.chunkZ);
  }

  completeWorkerPage(page) {
    const current = this.cache.get(page.key);
    if (current && !current.renderPixelsDirty
        && this.pageEditsMatch(current.editState, page.chunkX, page.chunkZ)) return current;
    if (!page.tilePixels || !page.surfaceMaskPixels || !page.waterFieldPixels || !page.waterFlowPixels || !page.waterAppearancePixels
        || page.renderPixelsDirty) {
      throw new Error('World chunk worker must return a complete render-ready terrain page.');
    }
    if (!page.waterGenerationRecorded && Number.isFinite(page.timings?.waterGenerationMs)) {
      recordWaterGeneration(page, page.timings.waterGenerationMs);
    }
    this.clock += 1;
    const completed = { ...page, revision: this.revision, lastUsed: this.clock };
    this.cache.set(page.key, completed);
    this.evictCache();
    return completed;
  }

  toDocument() {
    const document = super.toDocument();
    return {
      ...document,
      chunks: document.chunks.map((chunk) => encodeChunkDocument(chunk, this.chunkSize)),
    };
  }

  loadInfiniteDocument(document) {
    assertGeneratorMetadata(document.world?.generator, this.generator.toMetadata());
    const chunks = decodeAndValidateChunks(document.chunks, this.chunkSize, this.vertexSize);
    const forestEdits = normalizeForestEditDocument(document.forestEdits ?? {});
    super.loadInfiniteDocument({ ...document, chunks, forestEdits });
  }

  clearOverrides() {
    this.worldStateEpoch += 1;
    this.cancelAllPending('World chunk request superseded by a world change.');
    return super.clearOverrides();
  }

  restoreSnapshot(snapshot) {
    this.worldStateEpoch += 1;
    this.cancelAllPending('World chunk request superseded by a world change.');
    super.restoreSnapshot(snapshot);
  }

  /**
   * Internal synchronous load transaction snapshot. The referenced maps/source
   * are replaced, never mutated, by loadDocument, so retaining references avoids
   * cloning a potentially very large Azgaar guidance atlas solely for rollback.
   */
  createTransactionSnapshot() {
    return Object.freeze({
      tileOverrides: this.tileOverrides,
      heightOverrides: this.heightOverrides,
      baseTerrain: this.baseTerrain,
      forestEdits: this.forestEdits,
    });
  }

  restoreTransactionSnapshot(snapshot, { emit = true } = {}) {
    this.worldStateEpoch += 1;
    this.cancelAllPending('World chunk request superseded by a world change.');
    if (this.baseTerrain !== snapshot.baseTerrain) {
      this.setBaseTerrain(snapshot.baseTerrain);
    }
    this.tileOverrides = snapshot.tileOverrides;
    this.heightOverrides = snapshot.heightOverrides;
    this.forestEdits = snapshot.forestEdits;
    this.cache.clear();
    if (emit) this.emit({ kind: 'reset' });
  }

  loadDocument(document) {
    this.worldStateEpoch += 1;
    this.cancelAllPending('World chunk request superseded by a world change.');
    const previous = this.createTransactionSnapshot();

    try {
      if (document?.version !== INFINITE_WORLD_FORMAT_VERSION) {
        throw new Error(
          'This file uses an older dense map format that is no longer supported. '
          + 'Use a current infinite-world save, or import Azgaar Full JSON.',
        );
      }
      this.loadInfiniteDocument(document);
      this.cache.clear();
      this.emit({ kind: 'reset' });
    } catch (error) {
      try {
        this.restoreTransactionSnapshot(previous, { emit: false });
      } catch (rollbackError) {
        throw new AggregateError(
          [error, rollbackError],
          'World load failed and the previous base terrain could not be restored.',
        );
      }
      throw error;
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelAllPending('World chunk request cancelled by store disposal.');
    this.cache.clear();
    this.generatedTileBlocks.clear();
    this.generatedHeightBlocks.clear();
    this.lastTileBlock = null;
    this.lastHeightBlock = null;
    this.listeners.clear();

    const errors = [];
    try {
      this.contentProvider?.dispose?.();
    } catch (error) {
      errors.push(error);
    }
    try {
      this.chunkWorker.dispose();
    } catch (error) {
      errors.push(error);
    }

    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) {
      throw new AggregateError(errors, 'World store disposal failed.');
    }
  }
}
