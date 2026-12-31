import { frame } from '../../../config/FrameArchitecture.js';
import { meadowPageGrowthKey } from './MeadowGrowthUpdates.js';
import { createMeadowPathSampler } from './MeadowPathSampler.js';
import { rockSignatureForChunk, rocksInfluencingChunk } from '../chunkRockSignature.js';
import { livingAtSlot } from '../forest/LivingForest.js';
import { createForestDensitySampler } from '../forest/ForestFloor.js';
import { collectDebrisGrassZones } from '../UnderstoryClearance.js';
import { footprintPhase, footprintShape } from '../groundContact/ecologicalFootprint.js';

import { createMeadowGroundSample } from './MeadowGroundSample.js';
import { identityOf } from './MeadowSharedGroundInputs.js';
export { MIN_GRASS_STRENGTH } from './MeadowGroundSample.js';

/** A tree's root zone scales with its size, within these bounds. */
const EMPTY_ROCKS = Object.freeze([]);
const ROOT_SCALE_MIN = 0.5;
const ROOT_SCALE_MAX = 2;

/**
 * The ground under the meadow grass: height, whether grass grows, and which
 * silhouette it wears, read from the terrain pages already resident in the
 * terrain view — never from the generator, which would stall a frame.
 *
 * A meadow tile is chunk-aligned, so `forTile` resolves its page once and the
 * returned sampler answers every stem of the tile against that one page.
 */
export class MeadowGroundSampler {
  /**
   * @param {object} options
   * @param {object} options.terrainView InfiniteTerrainView (slots, worldStore)
   * @param {Iterable<number>} options.tileIds biomes grass grows on
   * @param {Uint8Array} options.shapeTable shape id per tile id
   * @param {() => object | null} [options.forestFieldProvider]
   * @param {object} [options.forestFloorConfig] trees.forestFloor
   * @param {() => object[]} [options.rockPlacementsProvider] canonical rock placements
   * @param {{ radius: number, falloff: number, flatten: number }} [options.rocks] config.rocks
   * @param {(chunkX: number, chunkZ: number) => object[] | null} [options.treePlacementsProvider]
   *   a chunk's built tree placements, null while they stream
   */
  constructor({
    terrainView, tileIds, shapeTable, forestFieldProvider = () => null, forestFloorConfig = null,
    rockPlacementsProvider = () => [], rocks = null, growth = null, pathConfig = null,
    treePlacementsProvider = null, bushPlacementsProvider = null,
    debrisPlacementsProvider = null, debrisFootprintsProvider = null,
  }) {
    this.treePlacementsProvider = treePlacementsProvider;
    this.bushPlacementsProvider = bushPlacementsProvider;
    this.debrisPlacementsProvider = debrisPlacementsProvider;
    this.debrisFootprintsProvider = debrisFootprintsProvider;
    const rootZone = forestFloorConfig?.rootZone;
    this.rootZone = treePlacementsProvider && rootZone?.enabled !== false && rootZone
      ? { radius: rootZone.radius, falloff: rootZone.falloff, maxReach: (rootZone.radius + rootZone.falloff) * ROOT_SCALE_MAX }
      : null;
    this.terrainView = terrainView;
    this.eligibility = new WeakMap();
    this.eligible = new Uint8Array(256);
    for (const id of tileIds) this.eligible[id] = 1;
    this.shapeTable = shapeTable;
    this.growth=growth;
    this.pathConfig = pathConfig;
    this.paths=createMeadowPathSampler(pathConfig);
    this.forestFieldProvider = forestFieldProvider;
    this.forestFloorConfig = forestFloorConfig;
    this.forestSamplers = new Map();
    this.rockPlacementsProvider = rockPlacementsProvider;
    this.rocks = rocks;
    this.rockPlacements = [];
    this.revision = 0;
    this.lastTerrainRevision = Number.NaN;
    this.lastFocusChunkKey = null;
    this.lastRockPlacements = null;
  }

  setGrowth(growth,shapeTable) {
    this.growth=growth;this.shapeTable=shapeTable;
    this.growthPageKeys=new WeakMap();this.revision++;
  }

  growthKey(slot) {
    if(!this.growth)return '';
    this.growthPageKeys??=new WeakMap();
    const cached=this.growthPageKeys.get(slot.page);
    if(cached?.revision===slot.pageRevision)return cached.key;
    const key=':'+meadowPageGrowthKey(slot.page.tiles,this.growth,this.shapeTable);
    this.growthPageKeys.set(slot.page,{revision:slot.pageRevision,key});return key;
  }

  get chunkSize() {
    return this.terrainView.worldStore.chunkSize;
  }

  get tileSize() {
    return this.terrainView.worldStore.tileSize;
  }

  get chunkWorldSize() {
    return this.chunkSize * this.tileSize;
  }

  /** Indexes the resident slots by chunk; call once a frame before `forTile`. */
  beginFrame() {
    const rockPlacements = this.rocks ? (this.rockPlacementsProvider?.() ?? EMPTY_ROCKS) : EMPTY_ROCKS;
    const forest = this.forestFieldProvider?.() ?? null;
    if (forest !== this.forest) {
      this.forest = forest;
      this.forestSamplers.clear();
      this.revision++;
    }
    const terrainRevision = this.terrainView.contentRevision ?? 0;
    const focusChunkKey = this.terrainView.focusChunkKey ?? null;
    if (terrainRevision !== this.lastTerrainRevision
        || focusChunkKey !== this.lastFocusChunkKey
        || rockPlacements !== this.lastRockPlacements) {
      this.revision += 1;
      this.lastTerrainRevision = terrainRevision;
      this.lastFocusChunkKey = focusChunkKey;
      this.lastRockPlacements = rockPlacements;
    }
    this.rockPlacements = rockPlacements;
    this.slotsByChunk ??= new Map();
    this.slotsByChunk.clear();
    for (const slot of this.terrainView.slots) {
      const descriptor = slot.descriptor;
      if (descriptor && slot.page && !slot.loading) this.slotsByChunk.set(`${descriptor.chunkX}:${descriptor.chunkZ}`, slot);
    }
  }

  /** The resident slot holding a chunk, with a committed page; null while it streams. */
  slotFor(chunkX, chunkZ) {
    if (!this.slotsByChunk) this.beginFrame();
    return this.slotsByChunk.get(`${chunkX}:${chunkZ}`) ?? null;
  }

  /** Conservative exact eligibility check before allocating a blade tile. */
  canGrowAt(centerX, centerZ, half) {
    const slot = this.slotFor(...this.chunkOf(centerX, centerZ));
    if (!slot?.page?.tiles) return true;
    const { originCellX, originCellZ } = slot.descriptor;
    const size = this.chunkSize, scale = this.tileSize;
    const x0 = Math.max(0, Math.floor((centerX - half) / scale - originCellX));
    const x1 = Math.min(size - 1, Math.floor((centerX + half) / scale - originCellX));
    const z0 = Math.max(0, Math.floor(-(centerZ + half) / scale - originCellZ));
    const z1 = Math.min(size - 1, Math.floor(-(centerZ - half) / scale - originCellZ));
    let cache, key;
    if (frame.grassCache) {
      cache = this.eligibility.get(slot.page);
      if (!cache || cache.revision !== slot.pageRevision || cache.tiles !== slot.page.tiles) {
        cache = { revision: slot.pageRevision, tiles: slot.page.tiles, regions: new Map() };
        this.eligibility.set(slot.page, cache);
      }
      key = ((z0 * size + x0) * size + z1) * size + x1;
      const known = cache.regions.get(key);
      if (known !== undefined) return known;
    }
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      if (this.eligible[slot.page.tiles[z * size + x]]) {
        cache?.regions.set(key, true);
        return true;
      }
    }
    cache?.regions.set(key, false);
    return false;
  }

  /**
   * What a tile at this canonical centre would build from — its page revision and
   * the rocks standing in its chunk — or null while the chunk streams. A rock set
   * that changes elsewhere leaves this tile's revision, and so its stems, alone.
   */
  revisionAt(centerX, centerZ, tileHalf = 4) {
    const slot = this.slotFor(...this.chunkOf(centerX, centerZ));
    if (!slot) return null;
    return this.tileRevision(slot, centerX, centerZ, tileHalf);
  }

  tileRevision(slot, centerX, centerZ, half) {
    const ecology = this.forestFloorConfig?.living?.scatter ? identityOf(livingAtSlot(slot)) : '';
    const forest = this.forest ? identityOf(this.forest) : '-';
    return `${slot.descriptor.key}:${slot.pageRevision}:${forest}:${ecology}:${this.rockSignature(slot.descriptor)}${this.growthKey(slot)}${this.paths.signature}${this.rootSignature(centerX, centerZ, half)}`;
  }

  /** Tree placement lists, one per chunk a trunk's root zone could reach this tile from. */
  rootChunks(centerX, centerZ, tileHalf) {
    const reach = tileHalf + this.rootZone.maxReach;
    const [x0, z0] = this.chunkOf(centerX - reach, centerZ + reach);
    const [x1, z1] = this.chunkOf(centerX + reach, centerZ - reach);
    const chunks = [];
    for (let chunkZ = z0; chunkZ <= z1; chunkZ += 1) {
      for (let chunkX = x0; chunkX <= x1; chunkX += 1) chunks.push(this.treePlacementsProvider(chunkX, chunkZ));
    }
    return chunks;
  }

  /** Debris placement lists (fallen trunks, stumps) within reach of a tile. */
  debrisChunks(centerX, centerZ, tileHalf) {
    if (!this.debrisPlacementsProvider) return [];
    const reach = tileHalf + 3.5;
    const [x0, z0] = this.chunkOf(centerX - reach, centerZ + reach);
    const [x1, z1] = this.chunkOf(centerX + reach, centerZ - reach);
    const chunks = [];
    for (let chunkZ = z0; chunkZ <= z1; chunkZ += 1) {
      for (let chunkX = x0; chunkX <= x1; chunkX += 1) chunks.push(this.debrisPlacementsProvider(chunkX, chunkZ));
    }
    return chunks;
  }

  /** Bush placement lists within reach of a tile. */
  bushChunks(centerX, centerZ, tileHalf) {
    if (!this.bushPlacementsProvider) return [];
    const reach = tileHalf + 2.5;
    const [x0, z0] = this.chunkOf(centerX - reach, centerZ + reach);
    const [x1, z1] = this.chunkOf(centerX + reach, centerZ - reach);
    const chunks = [];
    for (let chunkZ = z0; chunkZ <= z1; chunkZ += 1) {
      for (let chunkX = x0; chunkX <= x1; chunkX += 1) chunks.push(this.bushPlacementsProvider(chunkX, chunkZ));
    }
    return chunks;
  }

  /** Keyed on placement-list identity, so a tile rebuilds once its trees, bushes or deadwood arrive or change. */
  rootSignature(centerX, centerZ, tileHalf) {
    const treeSig = this.rootZone
      ? `:r${this.rootChunks(centerX, centerZ, tileHalf).map(list => (list ? identityOf(list) : '-')).join(',')}`
      : '';
    const bushSig = this.bushPlacementsProvider
      ? `:b${this.bushChunks(centerX, centerZ, tileHalf).map(list => (list ? identityOf(list) : '-')).join(',')}`
      : '';
    const debrisSig = this.debrisPlacementsProvider
      ? `:d${this.debrisChunks(centerX, centerZ, tileHalf).map(list => (list ? identityOf(list) : '-')).join(',')}`
      : '';
    return `${treeSig}${bushSig}${debrisSig}`;
  }

  /** Trunks, bushes, and fallen logs whose zone touches a tile: grass thins/parts round their foot. */
  rootsNear(centerX, centerZ, tileHalf) {
    const near = [];
    if (this.rootZone) {
      const { radius, falloff } = this.rootZone;
      for (const list of this.rootChunks(centerX, centerZ, tileHalf)) {
        for (const tree of list ?? []) {
          const scale = Math.min(ROOT_SCALE_MAX, Math.max(ROOT_SCALE_MIN, tree.heightScale ?? tree.scale ?? 1));
          const reach = (radius + falloff) * scale;
          if (Math.abs(tree.x - centerX) > tileHalf + reach || Math.abs(tree.z - centerZ) > tileHalf + reach) continue;
          // Deterministic per trunk, and the same phase the contact shade paints its duff at.
          const phase = footprintPhase(tree.x, tree.z);
          near.push({ x: tree.x, z: tree.z, radius: radius * scale, reach, phase, shape: footprintShape(phase) });
        }
      }
    }
    if (this.bushPlacementsProvider) {
      for (const list of this.bushChunks(centerX, centerZ, tileHalf)) {
        for (const bush of list ?? []) {
          const radius = Math.max(0.45, (bush.radius ?? 0.9) * 0.65);
          const reach = radius + 0.65;
          if (Math.abs(bush.x - centerX) > tileHalf + reach || Math.abs(bush.z - centerZ) > tileHalf + reach) continue;
          near.push({ kind: 'bush', x: bush.x, z: bush.z, radius, reach });
        }
      }
    }
    if (this.debrisPlacementsProvider) {
      const footprints = this.debrisFootprintsProvider?.() ?? [];
      for (const list of this.debrisChunks(centerX, centerZ, tileHalf)) {
        for (const zone of collectDebrisGrassZones(list, footprints)) {
          const pad = zone.kind === 'log' ? (zone.span ?? 1.8) + zone.reach : zone.reach;
          if (Math.abs(zone.x - centerX) > tileHalf + pad || Math.abs(zone.z - centerZ) > tileHalf + pad) continue;
          near.push(zone);
        }
      }
    }
    return near;
  }

  rockSignature(descriptor) {
    if (!this.rocks || this.rockPlacements.length === 0) return '';
    return rockSignatureForChunk({
      descriptor,
      rockPlacements: this.rockPlacements,
      chunkWorldSize: this.chunkWorldSize,
      radius: this.rocks.radius,
      falloff: this.rocks.falloff,
    });
  }

  /** Rocks close enough to touch a tile, with their reach squared, for the stem loop. */
  rocksNear(descriptor, centerX, centerZ, tileHalf) {
    if (!this.rocks || this.rockPlacements.length === 0) return [];
    const local = rocksInfluencingChunk({
      descriptor,
      rockPlacements: this.rockPlacements,
      chunkWorldSize: this.chunkWorldSize,
      radius: this.rocks.radius,
      falloff: this.rocks.falloff,
    });
    const near = [];
    // A placement's radius is its spacing from other boulders, wider than the
    // stone. grass-test's grass grows up to its stones, so only this share of
    // it is bare (1 keeps the whole spacing radius clear).
    const clearance = this.rocks.grassClearance ?? 1;
    for (const rock of local) {
      const radius = (rock.radius ?? this.rocks.radius) * clearance;
      const reach = radius + this.rocks.falloff;
      if (Math.abs(rock.x - centerX) > tileHalf + reach || Math.abs(rock.z - centerZ) > tileHalf + reach) continue;
      near.push({ x: rock.x, z: rock.z, radius, reach });
    }
    return near;
  }

  chunkOf(centerX, centerZ) {
    return [
      Math.floor(Math.floor(centerX / this.tileSize) / this.chunkSize),
      Math.floor(Math.floor(-centerZ / this.tileSize) / this.chunkSize),
    ];
  }

  forestSampler(slot) {
    const field = this.forestFieldProvider?.() ?? null;
    if (!field) return null;
    const key = `${slot.descriptor.key}:${slot.pageRevision}`;
    const cached = this.forestSamplers.get(key);
    if (cached && cached.field === field) return cached.sampler;
    if (this.forestSamplers.size > 64) this.forestSamplers.clear();
    const sampler = createForestDensitySampler({
      descriptor: slot.descriptor,
      field,
      kind: 'grass',
      config: this.forestFloorConfig,
      chunkWorldSize: this.chunkWorldSize,
    });
    this.forestSamplers.set(key, { field, sampler });
    return sampler;
  }

  /**
   * A sampler for the tile centred on a canonical point, or null while its
   * chunk is not resident. The sampler reads canonical metres and writes into
   * `out`: { height, strength, shape, path }; it returns false where no grass
   * grows.
   */
  forTile(centerX, centerZ, tileHalf = 4) {
    const tileSize = this.tileSize;
    const chunkSize = this.chunkSize;
    const slot = this.slotFor(...this.chunkOf(centerX, centerZ));
    if (!slot) return null;
    const page = slot.page;
    const descriptor = slot.descriptor;
    const mask = page.surfaceMaskPixels;
    const forest = this.forestSampler(slot);
    const { eligible, shapeTable, growth } = this;
    const worldSeed=this.terrainView.worldStore.generator?.toMetadata?.().seed ?? 0;
    // Only the rocks that can reach this tile are tested per stem.
    const rocks = this.rocksNear(descriptor, centerX, centerZ, tileHalf);
    const flatten = this.rocks?.flatten ?? 0;
    const roots = this.rootsNear(centerX, centerZ, tileHalf);
    const snapshot = {
      page: { tiles: page.tiles, heights: page.heights, surfaceMaskPixels: mask },
      descriptor, chunkSize, tileSize, eligible, shapeTable, growth, worldSeed, rocks, flatten, roots,
      living: this.forestFloorConfig?.living?.scatter ? livingAtSlot(slot) : null,
      pathConfig: this.pathConfig, forest: forest?.snapshot ?? null,
    };
    // Every input a worker may cache, by identity: a replaced page, canopy grid
    // or settings object, or a page revision, gets a new key.
    snapshot.sharedKey = [identityOf(page), slot.pageRevision, identityOf(snapshot.forest), identityOf(snapshot.living), identityOf(growth),
      identityOf(shapeTable), identityOf(eligible), identityOf(this.pathConfig), worldSeed, chunkSize, tileSize].join(':');
    const sample = createMeadowGroundSample(snapshot, { forest, paths: this.paths });
    // The same key `revisionAt` gives the tile, rocks included: a job whose
    // revision differs from its tile's is abandoned, so a mismatch here would
    // restart every build every frame.
    return { sample, snapshot, revision: this.tileRevision(slot, centerX, centerZ, tileHalf) };
  }
}
