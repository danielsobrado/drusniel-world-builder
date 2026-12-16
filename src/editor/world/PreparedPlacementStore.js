import { PreparedPlacementLabCache } from './PreparedPlacementLabCache.js';
import { createSampleLookup, getPreparedSample } from './PreparedSampleTable.js';
import { resolveForestSeed } from '../stylized/forest/ForestRuntimeConfig.js';
import { PerfCounters } from '../performance/qa/PerfCounters.js';
import { withinPreparationWindow } from './PlacementPreparationWindow.js';
import { PlacementChunkCodec } from '../../cache/PlacementChunkCodec.js';
import { createPlacementChunkCacheKey } from '../../cache/PlacementChunkRecipe.js';

const DEFAULT_CACHE_ENTRIES = 625;
const DEFAULT_CACHE_MIB = 192;
const BYTES_PER_MIB = 1024 * 1024;

/** Versioned worker preparation, separate from render residency. */
export class PreparedPlacementStore {
  constructor({ worldStore, revisionTracker, config, limit = null, maxBytes = null, derivedCache = null }) {
    this.world = worldStore;
    this.revisions = revisionTracker;
    this.derivedCache = derivedCache ?? worldStore?.derivedCache ?? null;
    const cacheConfig = config.preparedPlacementCache ?? {};
    this.limit = limit ?? cacheConfig.maxEntries ?? DEFAULT_CACHE_ENTRIES;
    this.maxBytes = maxBytes ?? (cacheConfig.maxMiB ?? DEFAULT_CACHE_MIB) * BYTES_PER_MIB;
    this.entries = new Map();
    this.pending = new Map();
    this.completed = [];
    this.completedHead = 0;
    this.disposed = false;
    this.clock = 0;
    this.window = null;
    this.pinnedKeys = new Set();
    this.arrayBytes = 0;
    this.lastPage = null;
    this.lastBaseTerrainRevision = worldStore.baseTerrainRevision ?? 0;
    this.lastGenerator = worldStore.generator ?? null;
    this.overrideIndexRevision = Number.NaN;
    this.overrideIndexSources = { tile: null, height: null };
    this.overrideIndexes = { tile: new Map(), height: new Map() };
    this.world.preparedPlacementSamples = this;
    const tileSize = worldStore.tileSize;
    this.ecology = { trees: config.trees, rocks: config.rocks, regionalPlacement: config.regionalPlacement,
      environment: config.environment ?? null, seed: resolveForestSeed(worldStore), tileSize };
    this.targets = [];
    const waterRange = Number(config.trees.habitat?.waterRangeMeters) || 0;
    if (waterRange > 0) this.targets.push({ label: 'water', maxCells: Math.ceil(waterRange / tileSize), targetTileId: config.water.tileId ?? 0 });
    if (config.shoreLife?.enabled || config.rocks?.coast?.enabled) this.targets.push({ label: 'coast',
      maxCells: Math.ceil((config.shoreLife?.coastalReachMeters ?? 48) / tileSize), targetTileId: 0, oceanOnly: true });
    if (config.path?.clearCells > 0) this.targets.push({ label: 'path', keepsClear: true, maxCells: config.path.clearCells, targetTileId: config.path.tileId ?? 13 });
    const slopeCells = (Number(config.trees.habitat?.slopeSampleDistance) || 4) / tileSize;
    const rockGridCells = (Number(config.rocks?.clusterSampleSpacing) || 6) / tileSize;
    this.halo = Math.ceil((Math.max(0, ...this.targets.map(t => t.maxCells),
      slopeCells + rockGridCells) + 1) / worldStore.chunkSize);
  }

  syncWorldState() {
    const baseRev = this.world.baseTerrainRevision ?? 0;
    const gen = this.world.generator ?? null;
    if (baseRev === this.lastBaseTerrainRevision && gen === this.lastGenerator) return;
    this.lastBaseTerrainRevision = baseRev;
    this.lastGenerator = gen;
    this.reset();
  }

  reset() {
    for (const token of this.pending.values()) {
      this.world.chunkWorker?.cancel?.(token.x, token.z, 'placement:');
    }
    this.entries.clear();
    this.pending.clear();
    this.completed.length = 0;
    this.completedHead = 0;
    this.lastPage = null;
    this.window = null;
    this.pinnedKeys.clear();
    this.overrideIndexes.tile.clear();
    this.overrideIndexes.height.clear();
    this.overrideIndexRevision = Number.NaN;
    this.arrayBytes = 0;
  }

  setWindow(x, z, radius) {
    this.syncWorldState();
    if (this.window?.x === x && this.window.z === z && this.window.radius === radius) return;
    if ((radius * 2 + 1) ** 2 > this.limit) throw new Error('Placement cache cannot hold its dependency window.');
    this.window = { x, z, radius };
    this.pinnedKeys.clear();
    for (let dz = -radius; dz <= radius; dz += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        this.pinnedKeys.add(`${x + dx}:${z + dz}`);
      }
    }
    for (const [key, token] of this.pending) {
      const cx = token.x;
      const cz = token.z;
      if (!withinPreparationWindow(cx, cz, this.window)) {
        this.world.chunkWorker.cancel?.(cx, cz, 'placement:');
        this.pending.delete(key);
        PerfCounters.inc('placementCancelledRequests');
      } else {
        token.workerPriority = 100 + Math.max(Math.abs(cx - x), Math.abs(cz - z));
        this.world.chunkWorker.reprioritize?.(cx, cz, token.workerPriority, 'placement:');
      }
    }
    this.purgeCompleted(item => !withinPreparationWindow(item.x, item.z, this.window));
    this.evictIfNeeded();
  }

  purgeCompleted(predicate) {
    let remaining = 0;
    for (let i = this.completedHead; i < this.completed.length; i += 1) {
      const item = this.completed[i];
      if (!item) continue;
      if (predicate(item)) {
        this.completed[i] = null;
        PerfCounters.inc('placementStaleResults');
      } else {
        remaining += 1;
      }
    }
    if (remaining === 0) {
      this.completed.length = 0;
      this.completedHead = 0;
    }
  }

  signature(x, z) { return this.revisions.signature(x, z, this.halo); }

  get(x, z) {
    const key = `${x}:${z}`;
    const entry = this.entries.get(key);
    if (!entry || entry.signature !== this.signature(x, z)) return null;
    entry.used = ++this.clock;
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.page;
  }

  rebuildOverrideIndexes() {
    const revision = this.world.revision ?? 0;
    if (revision === this.overrideIndexRevision
        && this.overrideIndexSources.tile === this.world.tileOverrides
        && this.overrideIndexSources.height === this.world.heightOverrides) {
      return;
    }
    const size = this.world.chunkSize;
    const build = (source) => {
      const buckets = new Map();
      for (const [key, value] of source) {
        const separator = key.indexOf(':');
        const x = Number(key.slice(0, separator));
        const z = Number(key.slice(separator + 1));
        const bucketKey = `${Math.floor(x / size)}:${Math.floor(z / size)}`;
        const rows = buckets.get(bucketKey) ?? [];
        rows.push({ key, value, x, z });
        buckets.set(bucketKey, rows);
      }
      return buckets;
    };
    this.overrideIndexes.tile = build(this.world.tileOverrides);
    this.overrideIndexes.height = build(this.world.heightOverrides);
    this.overrideIndexSources.tile = this.world.tileOverrides;
    this.overrideIndexSources.height = this.world.heightOverrides;
    this.overrideIndexRevision = revision;
  }

  overridesIn(kind, x, z, margin) {
    const source = kind === 'tile' ? this.world.tileOverrides : this.world.heightOverrides;
    if (source.persistedEntriesInRect) {
      const size = this.world.chunkSize;
      return source.persistedEntriesInRect(x * size - margin, (x + 1) * size + margin,
        z * size - margin, (z + 1) * size + margin);
    }
    this.rebuildOverrideIndexes();
    const size = this.world.chunkSize;
    const minX = x * size - margin;
    const maxX = (x + 1) * size + margin;
    const minZ = z * size - margin;
    const maxZ = (z + 1) * size + margin;
    const minBucketX = Math.floor(minX / size);
    const maxBucketX = Math.floor(maxX / size);
    const minBucketZ = Math.floor(minZ / size);
    const maxBucketZ = Math.floor(maxZ / size);
    const result = [];
    const index = this.overrideIndexes[kind];
    for (let bucketZ = minBucketZ; bucketZ <= maxBucketZ; bucketZ += 1) {
      for (let bucketX = minBucketX; bucketX <= maxBucketX; bucketX += 1) {
        for (const row of index.get(`${bucketX}:${bucketZ}`) ?? []) {
          if (row.x >= minX && row.x <= maxX && row.z >= minZ && row.z <= maxZ) {
            result.push([row.key, row.value]);
          }
        }
      }
    }
    return result;
  }

  evictIfNeeded() {
    let pinnedScans = 0;
    while (this.entries.size > this.limit || this.arrayBytes > this.maxBytes) {
      const oldest = this.entries.entries().next().value;
      if (!oldest) break;
      const [key, entry] = oldest;
      if (this.pinnedKeys.has(key)) {
        this.entries.delete(key);
        this.entries.set(key, entry);
        pinnedScans += 1;
        if (pinnedScans >= this.entries.size) break;
        continue;
      }
      this.arrayBytes -= entry.page.arrayBytes ?? 0;
      if (this.lastPage?.page === entry.page) this.lastPage = null;
      this.entries.delete(key);
      pinnedScans = 0;
    }
  }

  request(x, z, priority) {
    if (this.disposed || this.get(x, z)) return;
    if (!withinPreparationWindow(x, z, this.window)) return;
    const key = `${x}:${z}`;
    const signature = this.signature(x, z);
    const generator = this.world.generator;
    const existing = this.pending.get(key);
    if (existing?.signature === signature && existing?.generator === generator) return;
    this.world.chunkWorker.cancel?.(x, z, 'placement:');
    this.purgeCompleted(item => item.key === key);
    const token = { signature, generator, started: performance.now(), x, z, workerPriority: priority + 100 };
    this.pending.set(key, token);
    const margin = this.halo * this.world.chunkSize;
    const placementSamplingConfig = {
      targets: this.targets,
      ecology: this.ecology.trees.perChunk ? this.ecology : null,
      tileOverrides: this.overridesIn('tile', x, z, margin),
      heightOverrides: this.overridesIn('height', x, z, margin),
    };
    const current = () => !this.disposed && this.pending.get(key) === token
      && this.world.generator === generator && this.signature(x, z) === signature
      && withinPreparationWindow(x, z, this.window);
    const bake = () => this.world.chunkWorker.request(x, z, { priority: token.workerPriority, placementSamplingConfig });
    const result = this.labCache?.active && generator?.constructor?.name === 'ProceduralWorldGenerator'
      ? this.labCache.build({ chunkX: x, chunkZ: z, chunkSize: this.world.chunkSize,
        generator: generator.toMetadata(), placementSamplingConfig }, bake, current)
      : this.derivedCache?.enabled && typeof generator?.toMetadata === 'function'
        ? this.resolveWithDerivedCache({ x, z, priority, generator, placementSamplingConfig, bake, current })
        : bake();
    result
      .then(page => {
        if (page && current()) {
          this.completed.push({ key, x, z, token, page, completedAt: performance.now() });
        } else {
          if (this.pending.get(key) === token) this.pending.delete(key);
          PerfCounters.inc('placementStaleResults');
        }
      })
      .catch(error => {
        if (this.pending.get(key) === token) this.pending.delete(key);
        if (!error.cancelled && !this.disposed) { this.error = error; console.error('Placement preparation failed.', error); }
      });
  }

  async resolveWithDerivedCache({ x, z, priority, generator, placementSamplingConfig, bake, current }) {
    let cacheKey = null;
    try {
      cacheKey = await createPlacementChunkCacheKey({
        generatorMetadata: generator.toMetadata(),
        baseTerrain: this.world.baseTerrain ?? null,
        chunkX: x,
        chunkZ: z,
        chunkSize: this.world.chunkSize,
        placementSamplingConfig,
      });
      if (!current()) return null;
      const cachedPage = await this.derivedCache.get(cacheKey, PlacementChunkCodec);
      if (cachedPage) {
        if (current()) return cachedPage;
        this.derivedCache.metrics?.recordStaleRejected(cacheKey.domain);
        return null;
      }
    } catch {
      cacheKey = null;
    }
    if (!current()) return null;
    const genStartedAt = performance.now();
    const page = await bake();
    const generateMs = performance.now() - genStartedAt;
    if (cacheKey && this.derivedCache?.enabled) {
      if (current()) {
        this.derivedCache.metrics?.recordGenerate(cacheKey.domain, generateMs);
        this.derivedCache.putAsync(cacheKey, page, PlacementChunkCodec, {
          generateMs,
          speculative: Number.isFinite(priority) && priority >= 4,
        });
      } else {
        this.derivedCache.metrics?.recordStaleRejected(cacheKey.domain);
      }
    }
    return page;
  }

  ensureChunk(x, z, halo = 0, priority = 0) {
    let ready = true;
    for (let dz = -halo; dz <= halo; dz++) for (let dx = -halo; dx <= halo; dx++) {
      if (!this.get(x + dx, z + dz)) { this.request(x + dx, z + dz, priority); ready = false; }
    }
    return ready;
  }

  flush(shouldYield = null) {
    this.syncWorldState();
    while (this.completedHead < this.completed.length && !shouldYield?.()) {
      const idx = this.completedHead++;
      const item = this.completed[idx];
      this.completed[idx] = null;
      if (!item) continue;
      const { key, x, z, token, page } = item;
      if (this.pending.get(key) !== token
          || token.generator !== this.world.generator
          || token.signature !== this.signature(x, z)) {
        PerfCounters.inc('placementStaleResults');
        if (this.pending.get(key) === token) this.pending.delete(key);
        continue;
      }
      this.pending.delete(key);
      page.forestLookup = createSampleLookup(page.forestSamples);
      page.rockLookup = createSampleLookup(page.rockNodes);
      const previous = this.entries.get(key);
      this.arrayBytes += (page.arrayBytes ?? 0) - (previous?.page.arrayBytes ?? 0);
      if (previous) {
        if (this.lastPage?.page === previous.page) this.lastPage = null;
        this.entries.delete(key);
      }
      this.entries.set(key, { page, signature: token.signature, used: ++this.clock });
      this.world.installPreparedSamples(page);
      PerfCounters.inc('placementPreparedChunks');
      PerfCounters.set('placementPreparedLatencyMs', performance.now() - token.started);
    }
    if (this.completedHead >= 64 && this.completedHead * 2 >= this.completed.length) {
      this.completed.splice(0, this.completedHead);
      this.completedHead = 0;
    } else if (this.completedHead === this.completed.length) {
      this.completed.length = 0;
      this.completedHead = 0;
    }
    this.evictIfNeeded();
    const now = performance.now();
    let completedBytes = 0;
    let oldestCompleted = Number.POSITIVE_INFINITY;
    for (let i = this.completedHead; i < this.completed.length; i += 1) {
      const item = this.completed[i];
      if (!item) continue;
      completedBytes += item.page?.arrayBytes ?? 0;
      if (item.completedAt < oldestCompleted) oldestCompleted = item.completedAt;
    }
    let pinnedBytes = 0;
    let pinnedEntries = 0;
    for (const key of this.pinnedKeys) {
      const entry = this.entries.get(key);
      if (!entry) continue;
      pinnedEntries += 1;
      pinnedBytes += entry.page?.arrayBytes ?? 0;
    }
    PerfCounters.set('placementPreparedEntries', this.entries.size);
    PerfCounters.set('placementPreparedPending', this.pending.size);
    PerfCounters.set('placementPreparedArrayBytes', this.arrayBytes);
    PerfCounters.set('placementCompletedQueueEntries', this.completed.length - this.completedHead);
    PerfCounters.set('placementCompletedQueueBytes', completedBytes);
    PerfCounters.set('placementCompletedOldestMs', Number.isFinite(oldestCompleted) ? Math.max(0, now - oldestCompleted) : 0);
    PerfCounters.set('placementPinnedEntries', pinnedEntries);
    PerfCounters.set('placementPinnedBytes', pinnedBytes);
    let oldestRequest = Number.POSITIVE_INFINITY;
    for (const token of this.pending.values()) {
      if (token.started < oldestRequest) oldestRequest = token.started;
    }
    PerfCounters.set('placementOldestRequestMs', this.pending.size
      ? Math.max(0, now - oldestRequest) : 0);
  }

  // Per-sample callers hit one chunk thousands of times in a row; every signature change bumps
  // `revisions.revision`, so the last valid page stays valid until it or the generator moves.
  pageAt(x, z) {
    this.syncWorldState();
    const memo = this.lastPage;
    if (memo && memo.x === x && memo.z === z && memo.revision === this.revisions.revision
        && memo.generator === this.world.generator) return memo.page;
    const page = this.get(x, z);
    // A tracker without a revision counter cannot prove a page is still current.
    this.lastPage = page && Number.isFinite(this.revisions.revision) ? { x, z, page, revision: this.revisions.revision, generator: this.world.generator } : null;
    return page;
  }

  forestSample(x, z) {
    const size = this.world.chunkSize * this.world.tileSize;
    return getPreparedSample(this.pageAt(Math.floor(x / size), Math.floor(-z / size))?.forestLookup, x, z);
  }

  rockNode(x, z, spacing) {
    const size = this.world.chunkSize * this.world.tileSize;
    return getPreparedSample(this.pageAt(Math.floor(x * spacing / size), Math.floor(-z * spacing / size))?.rockLookup, x, z);
  }

  field(label, x, z) { return this.pageAt(x, z)?.fields[label] ?? null; }

  configureLabCache(transport) {
    if (this.disposed || this.world.generator?.constructor?.name !== 'ProceduralWorldGenerator') return false;
    this.labCache?.dispose();
    this.labCache = new PreparedPlacementLabCache(transport);
    return true;
  }

  dispose() {
    this.disposed = true;
    this.labCache?.dispose();
    this.labCache = null;
    for (const token of this.pending.values()) {
      this.world.chunkWorker.cancel?.(token.x, token.z, 'placement:');
    }
    if (this.world.preparedPlacementSamples === this) this.world.preparedPlacementSamples = null;
    this.entries.clear(); this.pending.clear(); this.completed.length = 0; this.completedHead = 0;
    this.lastPage = null;
    this.pinnedKeys.clear();
    this.overrideIndexes.tile.clear();
    this.overrideIndexes.height.clear();
    this.arrayBytes = 0;
  }
}
