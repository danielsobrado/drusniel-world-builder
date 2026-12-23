import { completeIterator, ITERATOR_PENDING } from './ResumableIterator.js';
import { cachedLodPlan } from './lod/CachedLodPlan.js';
import { treeAtlasColor } from './lod/treeAtlasColors.js';
import { publicationPending, stepViewRebuild, cancelStagedViewRebuild } from './StagedViewRebuild.js';
import { retainPendingScatterWindow } from './PendingScatterWindow.js';
import * as THREE from 'three/webgpu';
import { understoryLookAt } from '../biomes/understoryRampLooks.js';
import { valueNoise } from '../world/valueNoise2d.js';

/** Metres across a thicket and the gap beside it. */
const THICKET_METERS = 18;
const THICKET_SEED = 0x74686963;
import { PerfCounters } from '../performance/qa/PerfCounters.js';
import { materialList } from '../assets/assetUrl.js';
import { instanceCapacity } from './scatterMath.js';
import { CANDIDATE_PENDING, createStableChunkManifestBuilder, placementSignature } from './StableScatterManifest.js';
import {
  buildChunkLodPlan,
  iterateInstancedRenderers,
  disposeInstancedRenderers,
  pruneStateMap,
} from './lod/StylizedLodRuntime.js';
import { InstancePoolGrowth } from './lod/InstancePoolGrowth.js';
import { drawnRepresentations, ScatterInstanceRows, SCATTER_START_CAPACITY } from './lod/ScatterInstanceRows.js';
import { InstanceAnchor } from './lod/InstanceAnchor.js';
import { ScatterClusterField } from './forest/ScatterClusterField.js';
import { iterateAuthoredBushLods } from './forest/AuthoredBushLods.js';
import { forestFloorDensity, understoryClusterDensity } from './forest/ForestFloor.js';
import { resolveForestSeed } from './forest/ForestRuntimeConfig.js';
import { createPathClearanceField } from './TreeManifestStore.js';
import { iterateAuthoredMeshPrototypes, releaseAuthoredCollisionProxy } from './StylizedPrototypeBake.js';
import { registerPrototypeIndices } from './BiomeAssetPalette.js';
import { createBiomePrototypeSelector } from './BiomePrototypeSelector.js';
import { placementTileId } from '../biomes/BiomeLooks.js';
import { rockSkirtProximity, sampleMicrohabitat } from './MicrohabitatField.js';
import {
  BUSH_CAST_SHADOW,
  cloneBushMaterial,
  createBushProxyPrototype,
  fittedBushProxyLobes,
  resolveBushProxyProfile,
} from './BushRenderAssets.js';
import {
  composeBushMatrix,
  fitBushToGround,
  varyBushBiomeLook,
} from './bushInstanceTransform.js';
import { buildWinterVegetationPrototypes } from './flora/winterVegetationPrototypes.js';

const BUSH_CLUSTER_SEED_OFFSET = 0x5b;
const BUSH_PRIORITY_CHANNEL = 31;
const BUSH_RANDOM_CHANNEL_OFFSET = 64;
const BUSH_CANDIDATE_CHUNK_LIMIT = 128;

function lodSettings(config) {
  const bush = config.lod?.bush ?? {};
  const meshRadius = bush.meshRadius ?? config.bushes.residentRadius;
  const proxyRadius = Math.max(meshRadius, bush.proxyRadius ?? meshRadius + 1);
  return Object.freeze({
    enabled: config.lod?.enabled !== false,
    meshRadius,
    proxyRadius,
    forceNearWithinMeshRadius: bush.forceNearWithinMeshRadius === true,
    transitionMs: bush.transitionMs ?? 220,
    thresholds: {
      nearPixels: bush.nearPixels ?? 12,
      proxyPixels: bush.proxyPixels ?? 3,
      impostorPixels: bush.impostorPixels ?? 1,
      clusterPixels: bush.clusterPixels ?? 0.5,
      hysteresisRatio: bush.hysteresisRatio ?? 0.15,
    },
  });
}

function bushMatrix(placement) {
  return composeBushMatrix(placement);
}

/** Seed, brightness variation and the understory look of the biome the bush stands in. */
function bushAppearance(placement, terrainView, config, rules) {
  const baseLook = understoryLookAt(
    config,
    rules[placement.prototypeIndex]?.paletteTileId,
    placementTileId(terrainView, placement),
  );
  return {
    seed: placement.priority,
    colorVariation: 0.84 + placement.priority * 0.32,
    biomeLook: varyBushBiomeLook(baseLook, placement),
  };
}

function disposeBushPair(near, proxy) {
  for (const { geometry } of [near, proxy]) {
    releaseAuthoredCollisionProxy(geometry);
    geometry.dispose();
  }
  near.material.dispose();
  if (proxy.material !== near.material) proxy.material.dispose();
}

/**
 * Undergrowth as a first-class scatter layer.
 *
 * Bushes used to exist only as a side effect of saplings at forest edges, which
 * left glades bare. This places them from their own cluster field — thickets and
 * clear ground rather than even scatter — thinned under canopy by the shared
 * forest-floor rule so they ring woods instead of carpeting them.
 *
 * Boulders are hard blockers. Trees deliberately are not: reading the tree
 * manifest would make bush acceptance depend on whether that manifest happens to
 * be cached, and placement must stay independent of residency and approach
 * direction. Bushes instead use an independent deterministic random channel,
 * preventing exact tree/bush coordinate collisions without that coupling.
 */
export class StylizedBushView {
  constructor({
    terrainView,
    config,
    revisionTracker,
    forestFieldProvider = null,
    biomeAssetPalette = null,
    regionalCharacterField = null,
  }) {
    this.terrainView = terrainView;
    this.config = config;
    this.revisionTracker = revisionTracker;
    this.forestFieldProvider = forestFieldProvider;
    this.biomeAssetPalette = biomeAssetPalette;
    this.regionalCharacterField = regionalCharacterField;
    this.prototypeIndicesByAsset = new Map();
    this.prototypeBiomeRules = [];
    this.prototypeIndexForRoll = null;
    // Bumped by every `appendVariants`, so the resident-window key notices a
    // variant that streamed in while the camera stood still.
    this.prototypeRevision = 0;
    this.enabled = Boolean(config.bushes?.enabled);
    this.prototypes = [];
    this.proxyPrototypes = [];
    this.meshes = [];
    this.proxyMeshes = [];
    this.winterPrototypesInstalled = false;
    this.placements = [];
    this.manifestCache = new Map();
    this.manifestVersion = 0;
    this.pendingManifests = new Map();
    this.chunkLodStates = new Map();
    this.lastUpdateKey = null;
    this.pendingRebuild = null;
    this.disposed = false;
    this.clusterField = null;
    this.root = new THREE.Group();
    // Instances are written relative to this, not in canonical metres (InstanceAnchor).
    this.instanceAnchor = new InstanceAnchor();
    this.instanceRows = this.createInstanceRows();
    this.root.name = 'stylized-bushes';
    terrainView.scene.add(this.root);
  }

  createInstanceRows() {
    return new ScatterInstanceRows('bush', bushMatrix,
      placement => bushAppearance(placement, this.terrainView, this.config, this.prototypeBiomeRules));
  }

  createPrototypeSelector() {
    return this.prototypeBiomeRules.length ? createBiomePrototypeSelector({
      rules: this.prototypeBiomeRules,
      regionalCharacterField: this.regionalCharacterField,
      communities: true,
    }) : null;
  }

  /**
   * Install more authored bush variants alongside whatever is already resident.
   *
   * Variants stream in as the camera approaches the biomes they belong to, so
   * this is additive: existing prototypes keep their indices and their
   * instances, and only the new ones get renderers.
   */
  appendVariants(authoredVariants = []) {
    return completeIterator(this.appendVariantsJob(authoredVariants));
  }

  *appendVariantsJob(authoredVariants = []) {
    if (!this.enabled || this.disposed || authoredVariants.length === 0) return;
    const bushes = this.config.bushes;
    // Both fields describe the terrain, not the prop set, so they are built once
    // on the first variant and reused by every one that streams in later.
    this.clusterField ??= new ScatterClusterField({
      kind: 'bush',
      seed: resolveForestSeed(this.terrainView.worldStore),
      seedOffset: BUSH_CLUSTER_SEED_OFFSET,
      heightAt: (x, z) => this.terrainView.getCanonicalHeight(x, z),
      slopeSampleDistance: this.config.trees.habitat?.slopeSampleDistance ?? 4,
      config: bushes,
    });
    this.clusterField.localRevisionProvider = (x, z) => this.revisionTracker.signature(
      Math.floor(x / this.terrainView.chunkWorldSize), Math.floor(-z / this.terrainView.chunkWorldSize), 1);
    this.pathClearance ??= createPathClearanceField(this.terrainView, this.config);

    const firstNewPrototype = this.prototypes.length;
    const extracted = [];
    for (const { scene, definition } of authoredVariants) {
      const firstIndex = firstNewPrototype + extracted.length;
      const variants = definition.authoredBushLods === true
        ? yield* iterateAuthoredBushLods(scene, definition.scale)
        : yield* iterateAuthoredMeshPrototypes(scene, { scale: definition.scale });
      if (variants.length === 0) {
        throw new Error(`Bush variant ${definition.scene} produced no prototypes.`);
      }
      extracted.push(...variants.map((part, meshIndex) => ({
        ...part,
        meshIndex,
        motion: definition.motion,
        assetId: definition.id ?? definition.scene,
        scenePath: definition.scene,
      })));
      for (let index = 0; index < variants.length; index += 1) {
        this.prototypeBiomeRules.push({
          tileIds: definition.tileIds ?? null,
          paletteTileId: definition.paletteTileId ?? definition.tileIds?.[0],
          weight: definition.weight ?? 1,
          character: definition.character ?? null,
          characterStrength: definition.characterStrength,
          canopy: definition.canopy,
          affinity: definition.affinity ?? null,
          communityKey: `${definition.id ?? definition.scene}:${index}`,
        });
      }
      registerPrototypeIndices(
        this.prototypeIndicesByAsset,
        definition.id ?? definition.scene,
        firstIndex,
        variants.length,
      );
    }
    const newPrototypes = [];
    for (const [index, { geometry, source, motion, assetId, scenePath, meshIndex }] of extracted.entries()) {
      const sourceMaterial = materialList(source)[0];
      if (!sourceMaterial) {
        geometry.dispose();
        throw new Error(`Bush prototype ${source.name || index} has no material.`);
      }
      const rule = this.prototypeBiomeRules[firstNewPrototype + index];
      const proxyProfile = resolveBushProxyProfile(assetId);
      const prototype = {
        geometry,
        material: cloneBushMaterial(sourceMaterial, {
          config: this.config,
          motion,
          height: geometry.boundingBox.max.y - geometry.boundingBox.min.y,
          bounds: { min: geometry.boundingBox.min.toArray(), max: geometry.boundingBox.max.toArray() },
          tileId: rule?.paletteTileId ?? rule?.tileIds?.[0],
          biomeLook: true,
          atlasColor: treeAtlasColor(scenePath, sourceMaterial.name),
          profile: proxyProfile,
        }),
        kind: 'bush',
        instanceBiomeLook: true,
        height: geometry.boundingBox.max.y - geometry.boundingBox.min.y,
        prototypeId: `authored-bush-${rule.communityKey}`,
        assetId,
        scenePath,
        proxyProfile,
        proxyLobes: fittedBushProxyLobes(scenePath, meshIndex),
      };
      newPrototypes.push(prototype);
      yield prototype.material;
    }
    // Install dormant bare-branch winter shrubs & protruding dry grass tufts once
    // so tundra/glacier biomes grow genuine winter flora instead of white-painted summer bushes.
    if (!this.winterPrototypesInstalled) {
      this.winterPrototypesInstalled = true;
      const winterFirstIndex = firstNewPrototype + newPrototypes.length;
      const winterPrototypes = buildWinterVegetationPrototypes(this.config);
      for (const winter of winterPrototypes) {
        this.prototypeBiomeRules.push({
          tileIds: winter.tileIds,
          paletteTileId: winter.paletteTileId,
          weight: winter.weight,
          character: null,
          characterStrength: undefined,
          canopy: undefined,
          affinity: null,
          communityKey: winter.id,
        });
        newPrototypes.push({
          geometry: winter.geometry,
          material: winter.material,
          kind: 'bush',
          instanceBiomeLook: true,
          height: winter.height,
          prototypeId: winter.id,
          assetId: winter.id,
          scenePath: winter.id,
          proxyGeometry: winter.proxyGeometry,
          proxyMaterial: winter.proxyMaterial,
        });
        yield winter.geometry;
        yield winter.material;
        yield winter.proxyGeometry;
        yield winter.proxyMaterial;
      }
      registerPrototypeIndices(
        this.prototypeIndicesByAsset,
        'procedural-winter-vegetation',
        winterFirstIndex,
        winterPrototypes.length,
      );
    }
    this.prototypeIndexForRoll = this.createPrototypeSelector();
    const proxyColor = bushes.proxyColor ?? bushes.colorLarge;
    const newProxyPrototypes = [];
    for (const [index, prototype] of newPrototypes.entries()) {
      const rule = this.prototypeBiomeRules[firstNewPrototype + index];
      const authored = extracted[index]?.authoredProxy;
      const proxy = authored ? {
        ...prototype,
        geometry: authored.geometry,
        material: cloneBushMaterial(materialList(authored.source)[0], {
          config: this.config,
          motion: extracted[index].motion,
          profile: prototype.proxyProfile,
          height: prototype.height,
          bounds: {min: prototype.geometry.boundingBox.min.toArray(), max: prototype.geometry.boundingBox.max.toArray()},
          tileId: rule?.paletteTileId ?? rule?.tileIds?.[0],
          biomeLook: true,
        }),
      } : createBushProxyPrototype(
        prototype,
        { color: proxyColor, config: this.config, tileId: rule?.paletteTileId ?? rule?.tileIds?.[0], biomeLook: true },
      );
      newProxyPrototypes.push(proxy);
      yield proxy.geometry;
      yield proxy.material;
    }
    this.prototypes.push(...newPrototypes);
    this.proxyPrototypes.push(...newProxyPrototypes);
    this.prototypeHeight = Math.max(...this.prototypes.map((prototype) => prototype.height));

    const capacity = Math.min(SCATTER_START_CAPACITY, this.maxInstances());
    this.meshes.push(...yield* iterateInstancedRenderers({
      root: this.root,
      renderer: this.terrainView.renderer,
      partsByPrototype: newPrototypes.map((prototype) => [prototype]),
      capacity,
      name: `stylized-bush-near-${firstNewPrototype}`,
      castShadow: BUSH_CAST_SHADOW,
    }));
    this.proxyMeshes.push(...yield* iterateInstancedRenderers({
      root: this.root,
      renderer: this.terrainView.renderer,
      partsByPrototype: newProxyPrototypes.map((prototype) => [prototype]),
      capacity,
      name: `stylized-bush-proxy-${firstNewPrototype}`,
      castShadow: BUSH_CAST_SHADOW,
    }));
    this.prototypeRevision += 1;
  }

  evictVariants(keys) {
    const retired = new Set(keys.flatMap(key => this.prototypeIndicesByAsset.get(key) ?? []));
    if (!retired.size) return;
    cancelStagedViewRebuild(this);
    this.pendingRebuild = null;
    const remap = new Map();
    let next = 0;
    for (let index = 0; index < this.prototypes.length; index += 1) {
      if (retired.has(index)) {
        disposeInstancedRenderers(this.root, [this.meshes[index], this.proxyMeshes[index]]);
        disposeBushPair(this.prototypes[index], this.proxyPrototypes[index]);
      } else {
        remap.set(index, next++);
      }
    }
    const keep = (_value, index) => !retired.has(index);
    this.prototypes = this.prototypes.filter(keep);
    this.proxyPrototypes = this.proxyPrototypes.filter(keep);
    this.meshes = this.meshes.filter(keep);
    this.proxyMeshes = this.proxyMeshes.filter(keep);
    this.prototypeBiomeRules = this.prototypeBiomeRules.filter(keep);
    for (const [key, indices] of this.prototypeIndicesByAsset) {
      if (indices.some(index => retired.has(index))) this.prototypeIndicesByAsset.delete(key);
      else this.prototypeIndicesByAsset.set(key, indices.map(index => remap.get(index)));
    }
    this.prototypeHeight = this.prototypes.reduce((max, prototype) => Math.max(max, prototype.height), 0);
    this.prototypeIndexForRoll = this.createPrototypeSelector();
    this.prototypeRevision += 1;
    // Old rows and manifests refer to pre-eviction indices.
    this.instanceRows = this.createInstanceRows();
    this.placements = [];
    this.manifestCache.clear();
    this.pendingManifests.clear();
    this.candidateChunks?.clear();
    this.manifestVersion += 1;
  }

  /** The most instances one prototype could need. */
  maxInstances() {
    return instanceCapacity({
      residentRadius: lodSettings(this.config).proxyRadius + 1,
      perChunk: this.config.bushes.perChunk,
    });
  }

  /** Built when a rebuild runs: an install's staged view would not publish it. */
  poolGrowth(pool, prototypes, band) {
    return new InstancePoolGrowth(pool, {
      root: this.root,
      renderer: this.terrainView.renderer,
      partsByPrototype: prototypes.map(prototype => [prototype]),
      name: `stylized-bush-${band}`,
      castShadow: BUSH_CAST_SHADOW,
      maxCapacity: this.maxInstances(),
      counter: 'bushPoolGrowths',
    });
  }

  /**
   * Cluster coverage gates acceptance the same way forest suitability gates
   * trees: a candidate survives only when its stable priority falls under the
   * local density, so raising density reveals new bushes without moving existing
   * ones.
   */
  createCandidateEvaluator(forestField = this.forestFieldProvider?.(), habitatAt = (x, z) => forestField?.sample(x, z), rockSource = null) {
    const bushes = this.config.bushes;
    const rockSkirt = bushes.rockSkirt ?? 0;
    // shortcut: only the candidate's own chunk's boulders, so the cached candidate is the same whichever
    // manifest evaluates it; a boulder near a chunk border gets a skirt on its own side only. Upgrade
    // with a halo-1 snapshot once rock manifests are prepared one chunk past the bush window.
    const rocksAt = rockSkirt > 0 && rockSource
      ? (chunkX, chunkZ) => (rockSource.blockerSnapshotForChunk
        ? rockSource.blockerSnapshotForChunk(chunkX, chunkZ, 0)?.placements
        : rockSource.getBlockersForChunk?.(chunkX, chunkZ, 0)) ?? null
      : null;
    const forestFloorConfig = this.config.trees.forestFloor ?? {};
    const edgeAffinity = Number.isFinite(bushes.edgeAffinity) ? bushes.edgeAffinity : 0.45;
    const blocksPath = this.pathClearance?.exclusion();
    return (candidate) => {
      if (blocksPath?.(candidate)) return null;
      const cluster = this.clusterField.sample(candidate.x, candidate.z);
      const habitat = habitatAt(candidate.x, candidate.z);
      const regionalScrub = this.regionalCharacterField?.sampleChannel(
        candidate.x,
        candidate.z,
        'scrub',
      ) ?? 1;
      // Scrub districts thin thickets, not the shrub layer of a wood.
      // The woodland edge is a shrub belt in its own right, out past the last
      // trunks: without it shrubs peaked in the core and the meadow met the
      // wood at a line of trees (`edgeBelt`, 0 disables).
      const edge = habitat?.patchEdge ?? 0;
      const waterDist = habitat?.waterDistance ?? Infinity;
      const bankBoost = Number.isFinite(waterDist) && waterDist < 14 ? 1 - waterDist / 14 : 0;
      // The manifest's own halo already holds these chunks, so a miss only means "not yet".
      const rocks = rocksAt?.(candidate.ownerChunkX, candidate.ownerChunkZ);
      if (rocksAt && !rocks) return CANDIDATE_PENDING;
      const rockBoost = rocks ? rockSkirtProximity(candidate.x, candidate.z, rocks) * rockSkirt : 0;
      const clusterDensity = Math.max(understoryClusterDensity(
        cluster.density * regionalScrub,
        habitat,
        bushes.understoryDensity,
      // Squared: the ring is some 100 m wide, and a linear belt spread shrubs
      // across the whole meadow beside a wood instead of banding its edge.
      ), (bushes.edgeBelt ?? 0) * edge * edge, bankBoost * 0.88, rockBoost);
      if (clusterDensity <= 0) return null;
      const canopy = habitat
        ? forestFloorDensity(habitat, 'bush', forestFloorConfig)
        : 1;
      // Fringes are the densest band: cluster edge and forest edge both add.
      const fringe = 1 + edgeAffinity * Math.max(cluster.edge, habitat?.patchEdge ?? 0, bankBoost, rockBoost);
      // How thick a biome's undergrowth runs: a rainforest floor is a thicket,
      // a taiga's is thin, a savanna's is scattered scrub.
      const biome = bushes.densityByTile?.[candidate.tileId] ?? 1;
      // Shrubs gather into thickets with open floor between: an even shrub
      // layer read from the air as speckle (2026-11-15 capture). On deep snow,
      // tighten clustering (`thicket^3`) so dormant winter shrubs gather in sheltered pockets.
      const snowGround = this.config.biomeLooks?.snow?.ground?.[candidate.tileId] ?? 0;
      const thicket = valueNoise(candidate.x / THICKET_METERS, candidate.z / THICKET_METERS, THICKET_SEED) * 0.5 + 0.5;
      const thicketCurve = snowGround >= 0.5
        ? 0.05 + 3.2 * thicket * thicket * thicket
        : 0.12 + 2.4 * thicket * thicket;
      const density = Math.min(1, (clusterDensity * fringe * thicketCurve + bankBoost * 0.45) * canopy * biome);
      if (candidate.priority >= density) return null;
      const scaled = candidate.scale * (1 + (bushes.edgeScale ?? 0) * edge);
      const seat = fitBushToGround(
        { x: candidate.x, z: candidate.z, height: candidate.height, scale: scaled },
        bushes.radius ?? 0.55,
        (x, z) => this.terrainView.getCanonicalHeight(x, z),
      );
      const snowBurial = snowGround >= 0.5 ? 0.065 * snowGround * scaled : 0;
      return {
        // Edge shrubs stand taller: the step up from grass to crowns.
        scale: scaled,
        snowBurial,
        groundFitHeight: seat?.groundFitHeight ?? candidate.height,
        groundNormal: seat?.groundNormal ?? null,
        clusterId: cluster.clusterId,
        bushCoverage: cluster.coverage,
        bushEdge: cluster.edge,
        bushCanopy: canopy,
        bushSlope: cluster.slope,
        forestPatchId: habitat?.patchId ?? null,
        regionalScrub,
      };
    };
  }

  candidateCacheFor(context, forestField) {
    const chunks = this.candidateChunks ??= new Map();
    if (this.candidateContext !== context || this.candidateForest !== forestField) {
      this.candidateContext = context;
      this.candidateForest = forestField;
      this.candidateGeneration = (this.candidateGeneration ?? 0) + 1;
      chunks.clear();
    }
    const generation = this.candidateGeneration;
    return (x, z) => {
      const key = `${generation}:${x}:${z}`;
      let candidates = chunks.get(key);
      if (!candidates) {
        candidates = [];
        chunks.set(key, candidates);
        if (chunks.size > BUSH_CANDIDATE_CHUNK_LIMIT) chunks.delete(chunks.keys().next().value);
      }
      return candidates;
    };
  }

  manifestForChunk(chunkX, chunkZ, blockers, shouldYield = null, rockSource = null) {
    const forestField = this.forestFieldProvider?.();
    const context = [
      this.prototypeRevision,
      this.clusterField.signature,
      forestField?.signature ?? 'uniform',
      this.regionalCharacterField?.signature ?? 'uniform-regions',
      this.pathClearance?.signature ?? 'nopath',
      this.biomeAssetPalette?.revision ?? 0,
    ].join('|');
    const key = `${this.revisionTracker.signature(chunkX, chunkZ, 2)}|${context}|${blockers.signature}`;
    const cacheKey = `${chunkX}:${chunkZ}`;
    const cached = this.manifestCache.get(cacheKey);
    if (cached?.key === key) return cached.placements;

    const prepared = this.terrainView.preparedPlacement;
    if (prepared && !prepared.ensureChunk(chunkX, chunkZ, 2, 1)) return null;
    let state = this.pendingManifests.get(cacheKey);
    if (state?.key !== key) {
      const options = this.manifestOptions(chunkX, chunkZ, blockers, forestField, rockSource);
      // Candidates read boulders (rock skirt), so a rock variant streaming in starts a new candidate set.
      options.candidateCacheForChunk = this.candidateCacheFor(
        `${this.revisionTracker.revision}|${context}|r${rockSource?.prototypeRevision ?? 0}`, forestField);
      state = { key, builder: createStableChunkManifestBuilder(options) };
      this.pendingManifests.set(cacheKey, state);
    }
    const before = state.builder.progress;
    const placements = state.builder.step({ shouldYield });
    this.workProgress = (this.workProgress ?? 0) + state.builder.progress - before;
    if (placements === null) return null;
    this.pendingManifests.delete(cacheKey);
    this.manifestCache.set(cacheKey, { key, placements });
    this.manifestVersion += 1;
    return placements;
  }

  manifestOptions(chunkX, chunkZ, blockers, forestField, rockSource = null) {
    const bushes = this.config.bushes;
    const microScratch = { log: 0, treeBase: 0, water: 0, shade: 0, gap: 0 };
    let habitatX, habitatZ, habitat;
    const habitatAt = (x, z) => {
      if (x !== habitatX || z !== habitatZ) {
        habitatX = x;
        habitatZ = z;
        habitat = forestField?.sample(x, z) ?? null;
      }
      return habitat;
    };
    return {
      kind: 'bush',
      chunkX,
      chunkZ,
      chunkSize: this.terrainView.worldStore.chunkSize,
      tileSize: this.terrainView.worldStore.tileSize,
      perChunk: bushes.perChunk,
      tileIds: bushes.tileIds,
      tileAt: (cellX, cellZ) => this.terrainView.tileMap.get(cellX, cellZ),
      heightAt: (x, z) => this.terrainView.getCanonicalHeight(x, z),
      prototypeCount: this.prototypes.length,
      prototypeIndexForRoll: (roll, tileId, x, z) => {
        const needsHabitat = this.prototypeIndexForRoll.usesCanopy || this.prototypeIndexForRoll.usesMicrohabitat;
        const habitat = needsHabitat ? habitatAt(x, z) : null;
        const microhabitat = this.prototypeIndexForRoll.usesMicrohabitat
          ? sampleMicrohabitat(x, z, { habitat, out: microScratch })
          : null;
        const automaticIndex = this.prototypeIndexForRoll(
          roll,
          tileId,
          x,
          z,
          habitat,
          microhabitat,
        );
        return this.biomeAssetPalette?.resolvePrototypeIndex({
          tileId,
          layerId: 'bushes',
          automaticIndex,
          prototypeIndicesByAsset: this.prototypeIndicesByAsset,
          roll,
        }) ?? automaticIndex;
      },
      minScale: bushes.minScale,
      maxScale: bushes.maxScale,
      radiusForScale: (scale) => bushes.radius * scale,
      blockers: blockers.placements,
      randomChannelOffset: BUSH_RANDOM_CHANNEL_OFFSET,
      priorityChannel: BUSH_PRIORITY_CHANNEL,
      candidateEvaluator: this.createCandidateEvaluator(forestField, habitatAt, rockSource),
    };
  }

  update(timestamp, camera, rockSource = null) {
    if (this.disposed || !this.enabled || this.prototypes.length === 0) return;
    if (!this.terrainView.focusChunkKey || !camera) return;
    const focus = this.terrainView.focusChunk;
    const origin = this.terrainView.floatingOrigin.getState();
    this.instanceAnchor.place(this.root, origin);
    const settings = lodSettings(this.config);
    const renderRadius = settings.enabled
      ? settings.proxyRadius
      : this.config.bushes.residentRadius;
    const viewportHeight = this.terrainView.viewportHeight
      ?? this.terrainView.renderer.domElement.height ?? 1;
    const planKey = `${focus.chunkX}:${focus.chunkZ}:${this.revisionTracker.revision}:${viewportHeight}:${camera.fov}:${camera.zoom}:${this.prototypeRevision}`;
    const regionalLodFactor = this.regionalLodFactor ?? 1;
    const regionalSpatialBudget = this.regionalSpatialBudget ?? null;
    const spatialRevision = regionalSpatialBudget?.revision ?? 0;
    const plan = cachedLodPlan(this, `${planKey}:regional:${regionalLodFactor}:${spatialRevision}`, timestamp, settings.transitionMs / 8, () => settings.enabled
      ? buildChunkLodPlan({
        focus,
        radius: renderRadius + 1,
        chunkWorldSize: this.terrainView.chunkWorldSize,
        floatingOrigin: this.terrainView.floatingOrigin,
        camera,
        viewportHeight,
        objectHeight: this.prototypeHeight,
        thresholds: settings.thresholds,
        regionalLodFactor,
        regionalSpatialBudget,
        regionalLayer: 'bush',
        protectedChunkRadius: this.config.enhancements?.regionalBudget?.protectedChunkRadius,
        continuous: this.config.enhancements?.continuousLodTransitions === true,
        publicationPending: publicationPending(this),
        radii: {
          meshRadius: settings.meshRadius,
          proxyRadius: settings.proxyRadius,
          impostorRadius: settings.proxyRadius,
          clusterRadius: settings.proxyRadius,
          forceNearWithinMeshRadius: settings.forceNearWithinMeshRadius,
        },
        transitionStates: this.chunkLodStates,
        timestamp,
        transitionMs: settings.transitionMs,
        onTransition: ({ durationMs }) => {
          this.terrainView.postProcessing?.notifyReactive(
            'VEGETATION_LOD_CHANGED',
            Math.ceil(durationMs / (1000 / 60)),
          );
        },
      })
      : {
        entries: this.createNearOnlyPlan(focus, renderRadius),
        signature: `near:${focus.chunkX}:${focus.chunkZ}:${renderRadius}`,
      }, camera);
    if (this.previousPlan !== plan) {
      pruneStateMap(this.chunkLodStates, plan.entries);
      this.previousPlan = plan;
    }
    const revisionSignature = this.revisionTracker.windowSignature(focus, renderRadius + 1, 2);
    const updateKey = `${focus.chunkX}:${focus.chunkZ}:${revisionSignature}:${
      plan.signature
    }:${this.biomeAssetPalette?.revision ?? 0}:p${this.prototypeRevision}`
      // Boulders block bush placement, so a rock variant that streams in has to
      // reschedule this layer too — otherwise a stationary camera keeps bushes
      // that were scattered before the boulders existed.
      + `:r${rockSource?.prototypeRevision ?? 0}`;
    if (updateKey === this.lastUpdateKey && !this.pendingRebuild) return;
    if (this.pendingRebuild?.updateKey === updateKey) return;
    this.pendingRebuild = {
      key: `bush-lod:${updateKey}`,
      updateKey,
      focus: { ...focus },
      placementRadius: renderRadius + 1,
      plan,
      rockSource,
    };
  }

  applyPendingRebuild(shouldYield = null) {
    return stepViewRebuild(this, this.pendingRebuild, shouldYield,
      job => this.iterateRebuild(job.focus, job.placementRadius, job.plan, job.rockSource));
  }

  createNearOnlyPlan(focus, radius) {
    const entries = [];
    for (let chunkZ = focus.chunkZ - radius; chunkZ <= focus.chunkZ + radius; chunkZ += 1) {
      for (let chunkX = focus.chunkX - radius; chunkX <= focus.chunkX + radius; chunkX += 1) {
        entries.push({
          chunkX,
          chunkZ,
          representations: [{ band: 'near', fade: 1, ditherDirection: 1 }],
        });
      }
    }
    return entries;
  }

  blockersFor(chunkX, chunkZ, rockSource) {
    const snapshot = rockSource?.blockerSnapshotForChunk?.(chunkX, chunkZ, 1);
    if (rockSource?.blockerSnapshotForChunk) return snapshot;
    const placements = rockSource?.getBlockersForChunk?.(chunkX, chunkZ, 1) ?? [];
    return {
      placements,
      signature: placementSignature(placements),
    };
  }

  tryManifest(chunkX, chunkZ, rockSource) {
    const blockers = this.blockersFor(chunkX, chunkZ, rockSource);
    const manifest = blockers
      ? this.manifestForChunk(chunkX, chunkZ, blockers, this.currentShouldYield, rockSource)
      : null;
    if (manifest === null) {
      const reason = blockers ? 'prepared-field' : 'rock-manifest';
      this.blockedDependency = { reason, dependencyType: reason, chunkKeys: [`${chunkX}:${chunkZ}`] };
    }
    return manifest;
  }

  *awaitManifest(chunkX, chunkZ, rockSource) {
    let manifest = this.tryManifest(chunkX, chunkZ, rockSource);
    while (manifest === null) {
      yield ITERATOR_PENDING;
      manifest = this.tryManifest(chunkX, chunkZ, rockSource);
    }
    return manifest;
  }

  *iterateRebuild(focus, placementRadius, plan, rockSource) {
    retainPendingScatterWindow(this.pendingManifests, focus, placementRadius);
    PerfCounters.inc('bushRebuilds');
    const job = this.instanceRows.begin();
    const manifests = new Map();
    // Request the whole plan, including arrivals at fade 0. A blocked chunk
    // can wait on a worker while its siblings are requested and advanced.
    let pending = plan.entries.filter(entry => entry.representations.some(({ band }) => band !== 'culled'));
    while (pending.length) {
      const waiting = [];
      for (const entry of pending) {
        const { chunkX, chunkZ } = entry;
        const manifest = this.tryManifest(chunkX, chunkZ, rockSource);
        if (manifest === null) waiting.push(entry);
        else manifests.set(`${chunkX}:${chunkZ}`, manifest);
        yield;
      }
      pending = waiting;
      if (pending.length) yield ITERATOR_PENDING;
    }

    // The request keeps refreshing while this rebuild waits; its starting plan may hold
    // the first frame of a cross-fade, which draws the previous layout.
    const latestPlan = this.pendingRebuild?.plan ?? plan;
    if (this.stagedRebuild) this.stagedRebuild.publishedPlan = latestPlan;
    const activeChunks = new Set();
    const planByChunk = new Map(
      latestPlan.entries.map((entry) => [`${entry.chunkX}:${entry.chunkZ}`, entry]),
    );

    for (let chunkZ = focus.chunkZ - placementRadius;
      chunkZ <= focus.chunkZ + placementRadius;
      chunkZ += 1) {
      for (let chunkX = focus.chunkX - placementRadius;
        chunkX <= focus.chunkX + placementRadius;
        chunkX += 1) {
        const key = `${chunkX}:${chunkZ}`;
        activeChunks.add(key);
        const representations = drawnRepresentations(planByChunk.get(key));
        if (representations.length === 0) continue;
        const manifest = manifests.get(key) ?? (yield* this.awaitManifest(chunkX, chunkZ, rockSource));
        yield* this.instanceRows.stageChunk(job, key, manifest, representations);
      }
    }
    yield* this.instanceRows.stageRetired(job);

    let counts;
    const near = this.poolGrowth(this.meshes, this.prototypes, 'near');
    const proxy = this.poolGrowth(this.proxyMeshes, this.proxyPrototypes, 'proxy');
    try {
      yield* near.prepare(this.instanceRows.requestedCounts(job, 'near'));
      yield* proxy.prepare(this.instanceRows.requestedCounts(job, 'proxy'));
      const grown = { near: near.replacements, proxy: proxy.replacements };
      if (this.sceneryPublicationBudget) {
        const proposed = this.instanceAnchor.proposed(this.terrainView.floatingOrigin.getState());
        const publication = yield* this.instanceRows.prepareCommit(job, near.renderers, proxy.renderers, proposed, false, grown);
        counts = yield* publication.publish(() => this.sceneryPublicationBudget);
        this.instanceAnchor.x = proposed.x;
        this.instanceAnchor.z = proposed.z;
      } else {
        this.instanceAnchor.follow(this.terrainView.floatingOrigin.getState());
        counts = this.instanceRows.commit(job, near.renderers, proxy.renderers, this.instanceAnchor, false, grown);
      }
      near.commit();
      proxy.commit();
    } finally {
      near.cancel();
      proxy.cancel();
    }
    this.instanceAnchor.place(this.root, this.terrainView.floatingOrigin.getState());
    if (counts.manifestsChanged) this.placements = this.instanceRows.placements();
    PerfCounters.set('bushNearInstances', counts.near);
    PerfCounters.set('bushProxyInstances', counts.proxy);
    PerfCounters.set('bushPlacementInstances', this.placements.length);
    PerfCounters.set('bushClusterFieldBuilds', this.clusterField.stats.builds);
    PerfCounters.set('bushClusterFieldCacheHits', this.clusterField.stats.cacheHits);

    for (const key of this.manifestCache.keys()) {
      if (activeChunks.has(key)) continue;
      this.manifestCache.delete(key);
      this.manifestVersion += 1;
    }
    return true;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelStagedViewRebuild(this);
    this.pendingRebuild = null;
    this.pendingManifests.clear();
    this.candidateChunks?.clear();
    this.terrainView.scene.remove(this.root);
    disposeInstancedRenderers(this.root, this.meshes);
    disposeInstancedRenderers(this.root, this.proxyMeshes);
    this.prototypes.forEach((near, index) => disposeBushPair(near, this.proxyPrototypes[index]));
    this.prototypes.length = 0;
    this.proxyPrototypes.length = 0;
    this.prototypeIndicesByAsset.clear();
    this.placements.length = 0;
    this.manifestCache.clear();
    this.chunkLodStates.clear();
  }
}
