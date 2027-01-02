import { applyJungleMist } from './ambient/jungleMistOutput.js';
import { authoredFoliageColor, cloneAuthoredNodeMaterial } from './AuthoredFoliageMaterial.js';
import { rockShadeEmission } from './forest/foliageLight.js';
import { groundLitEmission } from './worldSurfaceContext/WorldSurfaceContactNodes.js';
import { cachedLodPlan } from './lod/CachedLodPlan.js';
import { completeIterator, ITERATOR_PENDING } from './ResumableIterator.js';
import { publicationPending, stepViewRebuild, cancelStagedViewRebuild } from './StagedViewRebuild.js';
import { RockManifestStore } from './RockManifestStore.js';
import * as THREE from 'three/webgpu';
import { PerfCounters } from '../performance/qa/PerfCounters.js';
import { materialList } from '../assets/assetUrl.js';
import { iterateAuthoredMeshPrototypes } from './StylizedPrototypeBake.js';
import { instanceCapacity } from './scatterMath.js';
import {
  placementSignature,
} from './StableScatterManifest.js';
import {
  buildChunkLodPlan,
  createInstancedRenderers,
  iterateInstancedRenderers,
  disposeInstancedRenderers,
  pruneStateMap,
  writeInstances,
} from './lod/StylizedLodRuntime.js';
import { drawnRepresentations, ScatterInstanceRows } from './lod/ScatterInstanceRows.js';
import { InstanceAnchor } from './lod/InstanceAnchor.js';
import { ScatterClusterField } from './forest/ScatterClusterField.js';
import { resolveForestSeed } from './forest/ForestRuntimeConfig.js';
import { registerPrototypeIndices } from './BiomeAssetPalette.js';
import { createBiomePrototypeSelector } from './BiomePrototypeSelector.js';
import { bakeSnowNormal } from './snowDeposition.js';
import { buildFracturedBiomeRockPrototypes } from './fracturedRockPrototypes.js';
import { geologicalRockFamily } from './rockGeologicalFamilies.js';
import { createRockSnowCapGeometry } from './snow/RockSnowCapGeometry.js';
import { createRockSnowCapMaterial } from './snow/RockSnowCapMaterial.js';

// Reused across a rebuild: `compose` reads out of these, so only the matrix
// itself has to be a fresh object per instance.
const ROCK_UP = new THREE.Vector3(0, 1, 0);
const ROCK_SCRATCH = {
  position: new THREE.Vector3(),
  quaternion: new THREE.Quaternion(),
  yaw: new THREE.Quaternion(),
  normal: new THREE.Vector3(),
  scale: new THREE.Vector3(),
};
import { createPathClearanceField } from './TreeManifestStore.js';
import { iterateRiverbankRocks, DEFAULT_RIVERBANK_ROCKS } from './riverbankRocks.js';
import { RiverRockSource } from './RiverRockSource.js';
import { iterateCoastStones, DEFAULT_COAST_STONES } from './coastStones.js';
import { iterateSeabedRocks, DEFAULT_SEABED_ROCKS } from './seabedRocks.js';
import { iterateRockFormations, DEFAULT_ROCK_FORMATIONS } from './rockFormations.js';
import { applyRockWeathering, resolveRockWeathering } from './rockWeathering.js';
import { applyGroundContactDeform } from './worldSurfaceContext/GroundContactDeformer.js';
import { attribute, positionLocal } from 'three/tsl';
import { LOOK_SNOW_STEPS, biomeLook, placementTileId } from '../biomes/BiomeLooks.js';
import { fitRockToGround } from './rockGroundFit.js';
import { rockWaterContact } from './localRockWater.js';
import { staticWaterContactAt } from '../water/StaticWaterSample.js';
import { createOceanDistanceField } from '../water/OceanDistanceField.js';
import { coatCoverageOf, inheritCoatCoverage } from './surfaceCoatings/CoatCoverage.js';
import { applySunGapOutdoorSolid } from './forest/understoryShadowTransmittance.js';
import { minedRocks } from '../mining/MinedRocks.js';

const ROCK_CLUSTER_SEED_OFFSET = 0xa7;
/** Minimum triangles for a prototype to be scaled up 4.5–8.5x as a rock formation keystone/stone. */
const FORMATION_MIN_TRIANGLES = 400;
/** Picks for a formation stone, spread over the biome's prototypes, before a small one is taken as it is. */
const FORMATION_PICKS = 8;
const GOLDEN_SHARE = 0.6180339887;
/** Minimum regional ground-snow depth (0..1) before near rocks mount volumetric snow-cap geometry. */
const SNOW_CAP_MIN_GROUND = 0.35;

function geometryTriangles(geometry) {
  if (!geometry) return 0;
  if (geometry.index) return Math.floor(geometry.index.count / 3);
  return Math.floor((geometry.attributes?.position?.count ?? 0) / 3);
}

/** Where a prototype meets the ground once placementMatrix sinks it, in its own space. */
function rockGroundLine(geometry, burial) {
  // Stay within WebGPU's 8-vertex-buffer limit once snow normal + instancing attributes attach.
  if (geometry.attributes?.tangent) geometry.deleteAttribute('tangent');
  bakeSnowNormal(geometry);
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const height = Math.max(0.1, max.y - min.y);
  const groundY = min.y + Math.max(0, Number(burial) || 0) * height;
  return { smoothNormal: true, groundY, height: max.y - groundY, centre: [(min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2] };
}

/**
 * WSC `settle` conform (PR 5): the boulder's rim over a hollow or a convex ridge is
 * pulled down onto the ground; the LOD runtime writes `instancePlantRoot` for it.
 */
function seatRockOnGround(material, ground) {
  material.userData.plantMotionAnchor = true;
  material.positionNode = applyGroundContactDeform(material.positionNode ?? positionLocal, {
    profile: 'rock', height: ground.height, groundY: ground.groundY,
    rootNode: attribute('instancePlantRoot', 'vec3'),
  });
}

/**
 * Keep the source GLB's authored stylized texture. Upstream only overrides the
 * PBR response (roughness, metalness and flat shading); deleting the map turns
 * its warm, painted rocks into featureless silhouettes.
 */
export function createStylizedRockMaterial(mesh, config, weathering, geometry = null, { flatShading = true, family = null } = {}) {
  // A rock of a geological family takes its look from there; its file brings only the shape and its shades.
  const source = mesh && !family ? materialList(mesh)[0] : null;
  const material = source
    ? cloneAuthoredNodeMaterial(source)
    : new THREE.MeshStandardNodeMaterial({ name: 'fractured-alpine-rock', vertexColors: Boolean(geometry?.attributes?.color) });
  if ('roughness' in material) material.roughness = 1;
  if ('metalness' in material) material.metalness = 0;
  // A procedural rock has no painted map for `rocks.color` (white) to preserve: its
  // albedo is its geological family's mineral, or it renders as white chalk.
  const mineral = family ? geologicalRockFamily(family) : null;
  if (mineral && 'color' in material) {
    material.color = new THREE.Color(mineral.mineralCool).lerp(new THREE.Color(mineral.mineralWarm), 0.5);
  }
  if (config?.rocks?.color && 'color' in material) {
    material.color = mineral ? material.color.multiply(new THREE.Color(config.rocks.color)) : new THREE.Color(config.rocks.color);
  }
  material.flatShading = flatShading;
  const ground = geometry ? rockGroundLine(geometry, config?.rocks?.burial) : null;
  if (ground) seatRockOnGround(material, ground);
  // Preserve painted planes while adding moss, local wetness, fractured cold stone and contact tone.
  if (weathering) {
    applyRockWeathering(material, {
      settings: weathering.settings,
      seaLevel: weathering.seaLevel,
      localWater: weathering.localWater ?? true,
      biomeLook: weathering.biomeLook ?? true,
      ground,
      surfaceLook: weathering.surfaceLook,
      rainAmount: weathering.rainAmount,
      rootNode: ground ? attribute('instancePlantRoot', 'vec3') : null,
      impactSettings: config?.water?.coast?.rockImpact?.enabled
        && ['medium', 'high', 'ultra'].includes(config?.water?.qualityTier)
        ? config.water.coast.rockImpact.wetness : null,
    });
  }
  const stone = material.colorNode ?? authoredFoliageColor(material);
  material.emissiveNode = groundLitEmission(material, rockShadeEmission(stone, {
    snowCover: coatCoverageOf(material).snow ?? null,
  }), stone);
  applyJungleMist(material, config?.ambientEffects);
  applySunGapOutdoorSolid(material, 'rock');
  material.needsUpdate = true;
  return material;
}

function lodSettings(config) {
  const rock = config.lod?.rock ?? {};
  const meshRadius = rock.meshRadius ?? config.rocks.residentRadius;
  const proxyRadius = Math.max(meshRadius, rock.proxyRadius ?? 3);
  return Object.freeze({
    enabled: config.lod?.enabled !== false,
    meshRadius,
    proxyRadius,
    transitionMs: rock.transitionMs ?? 240,
    thresholds: {
      nearPixels: rock.nearPixels ?? 16,
      proxyPixels: rock.proxyPixels ?? 1.5,
      impostorPixels: rock.impostorPixels ?? 0.5,
      clusterPixels: rock.clusterPixels ?? 0.25,
      hysteresisRatio: rock.hysteresisRatio ?? 0.15,
    },
  });
}

function disposePrototypeParts(prototypes) {
  for (const parts of prototypes) {
    for (const part of parts) {
      part.geometry?.dispose();
      part.material?.dispose();
    }
  }
  prototypes.length = 0;
}

export class StylizedRockView {
  constructor({
    terrainView,
    config,
    revisionTracker,
    biomeAssetPalette = null,
    regionalCharacterField = null,
  }) {
    this.terrainView = terrainView;
    this.config = config;
    this.revisionTracker = revisionTracker;
    this.riverRocks = new RiverRockSource(() => terrainView.worldStore?.generator ?? null);
    this.riverbankConfig = { ...DEFAULT_RIVERBANK_ROCKS, ...(config.rocks?.riverbank ?? {}) };
    this.coastStoneConfig = { ...DEFAULT_COAST_STONES, ...(config.rocks?.coast ?? {}) };
    this.seabedRockConfig = { ...DEFAULT_SEABED_ROCKS, ...(config.rocks?.seabed ?? {}) };
    this.formationConfig = { ...DEFAULT_ROCK_FORMATIONS, ...(config.rocks?.formations ?? {}) };
    this.rockWeatheringSettings = resolveRockWeathering(config.rocks?.weathering);
    this.oceanDistance = this.coastStoneConfig.enabled
      ? createOceanDistanceField(terrainView, config.shoreLife?.coastalReachMeters ?? 48) : null;
    this.biomeAssetPalette = biomeAssetPalette;
    this.regionalCharacterField = regionalCharacterField;
    this.prototypeIndicesByAsset = new Map();
    this.prototypeBiomeRules = [];
    this.prototypeIndexForRoll = null;
    // Bumped by every `appendVariants`, so the resident-window key notices a
    // variant that streamed in while the camera stood still.
    this.prototypeRevision = 0;
    this.prototypes = [];
    this.proxyPrototypes = [];
    this.prototypeHeights = [];
    this.prototypeFootprints = [];
    this.prototypeEllipses = [];
    this.meshes = [];
    this.proxyMeshes = [];
    this.snowCapMaterial = null;
    this.snowCapGeometries = [];
    this.snowCapMeshes = [];
    this.snowCapCapacity = 0;
    this.proceduralAlpineInstalled = false;
    this.placements = [];
    this.placementsByChunk = new Map();
    this.clusterField = null;
    this.signature = '';
    this.manifestBuildBudgetMs = config.streaming?.rockManifestBuildBudgetMs
      ?? config.streaming?.heavyBuildBudgetMs
      ?? 3;
    this.manifestStore = new RockManifestStore(this);
    this.manifestCache = this.manifestStore.cache;
    this.pendingManifestBuilds = this.manifestStore.pending;
    this.manifestFrameTimestamp = null;
    this.prototypeBiomeRulesSignature = '[]';
    this.chunkLodStates = new Map();
    this.lastUpdateKey = null;
    this.pendingRebuild = null;
    this.disposed = false;
    this.root = new THREE.Group();
    // Instances are written relative to this, not in canonical metres (InstanceAnchor).
    this.instanceAnchor = new InstanceAnchor();
    this.instanceRows = new ScatterInstanceRows('rock', placement => this.placementMatrix(placement),
      placement => this.placementAppearance(placement));
    this.root.name = 'stylized-rocks';
    terrainView.scene.add(this.root);
  }

  /** Sink each boulder by a fraction of its height and seat it gently into the slope. */
  placementMatrix(placement) {
    const burial = Math.max(0, Number(this.config.rocks.burial) || 0)
      * (this.prototypeHeights[placement.prototypeIndex] ?? this.prototypeHeight) * placement.scale;
    const rotation = placement.groundNormal
      ? ROCK_SCRATCH.quaternion.setFromUnitVectors(
        ROCK_UP,
        ROCK_SCRATCH.normal.fromArray(placement.groundNormal),
      ).multiply(ROCK_SCRATCH.yaw.setFromAxisAngle(ROCK_UP, placement.rotationY))
      : ROCK_SCRATCH.quaternion.setFromAxisAngle(ROCK_UP, placement.rotationY);
    return new THREE.Matrix4().compose(
      ROCK_SCRATCH.position.set(placement.x, placement.height - burial, placement.z),
      rotation,
      ROCK_SCRATCH.scale.setScalar(placement.scale),
    );
  }

  placementAppearance(placement) {
    const colorRange = Math.max(0, Number(this.config.rocks.colorVariation) || 0);
    return {
      seed: placement.priority,
      colorVariation: 1 - colorRange * 0.5 + placement.priority * colorRange,
      surfaceData: placement.surfaceData,
      biomeLook: biomeLook(this.config.biomeLooks, 'rock', placementTileId(this.terrainView, placement)),
    };
  }

  /**
   * Install more authored rock variants alongside whatever is already resident.
   *
   * Variants stream in as the camera approaches the biomes they belong to, so
   * this is additive: existing prototypes keep their indices and their
   * instances, and only the new ones get renderers.
   */
  appendVariants(authoredVariants = []) {
    return completeIterator(this.appendVariantsJob(authoredVariants));
  }

  *appendVariantsJob(authoredVariants = []) {
    if (!this.config.rocks.enabled || this.disposed || authoredVariants.length === 0) return;
    const firstNewPrototype = this.prototypes.length;
    const extracted = [];
    const proxyOverrides = [];
    for (const { scene, definition } of authoredVariants) {
      const firstIndex = firstNewPrototype + extracted.length;
      const variants = yield* iterateAuthoredMeshPrototypes(scene, {
        scale: definition.scale,
        rootNames: definition.rootNames,
      });
      if (variants.length === 0) {
        throw new Error(`Rock variant ${definition.scene} produced no prototypes.`);
      }
      const farVariants = definition.farRootNames ? yield* iterateAuthoredMeshPrototypes(scene, {
        scale: definition.scale,
        rootNames: definition.farRootNames,
      }) : [];
      for (const [index, variant] of variants.entries()) {
        extracted.push({ ...variant, flatShading: definition.flatShading ?? true, family: definition.family });
        proxyOverrides.push(farVariants[index]?.geometry ?? null);
      }
      for (let index = 0; index < variants.length; index += 1) {
        this.prototypeBiomeRules.push({
          communityKey: `${definition.id ?? definition.scene}:${index}`,
          tileIds: definition.tileIds ?? null,
          weight: definition.weight ?? 1,
          character: definition.character ?? null,
          characterStrength: definition.characterStrength,
          canopy: definition.canopy,
          fallback: definition.fallback,
        });
      }
      registerPrototypeIndices(
        this.prototypeIndicesByAsset,
        definition.id ?? definition.scene,
        firstIndex,
        variants.length,
      );
    }
    // Install procedural fractured geological rock family prototypes once so alpine,
    // desert/badlands, and limestone biomes carry distinct natural fracture silhouettes.
    if (this.config.rocks.fractured !== false && !this.proceduralAlpineInstalled) {
      this.proceduralAlpineInstalled = true;
      const alpineFirstIndex = firstNewPrototype + extracted.length;
      const biomePrototypes = buildFracturedBiomeRockPrototypes();
      for (const [index, proto] of biomePrototypes.entries()) {
        extracted.push({ geometry: proto.geometry, source: null, flatShading: false, family: proto.family });
        proxyOverrides.push(proto.proxyGeometry);
        // Yielded so a cancelled install disposes them (installVariants tracks yields).
        yield proto.geometry;
        yield proto.proxyGeometry;
        this.prototypeBiomeRules.push({
          communityKey: `procedural-biome-fractured:${index}`,
          tileIds: proto.tileIds,
          weight: proto.weight,
          character: null,
          characterStrength: undefined,
          canopy: undefined,
        });
      }
      registerPrototypeIndices(
        this.prototypeIndicesByAsset,
        'procedural-biome-fractured',
        alpineFirstIndex,
        biomePrototypes.length,
      );
    }
    this.prototypeIndexForRoll = createBiomePrototypeSelector({
      rules: this.prototypeBiomeRules,
      regionalCharacterField: this.regionalCharacterField,
    });
    this.prototypeBiomeRulesSignature = JSON.stringify(this.prototypeBiomeRules);
    const newPrototypes = [];
    for (const { geometry, source, flatShading, family } of extracted) {
      const material = createStylizedRockMaterial(source, this.config, this.rockWeathering(), geometry, { flatShading, family });
      newPrototypes.push({ geometry, material, kind: 'rock',
        instanceSurface: Boolean(this.rockWeatheringSettings),
        instanceBiomeLook: Boolean(this.rockWeatheringSettings) });
      yield material;
    }
    this.prototypes.push(...newPrototypes);
    // Both fields describe the terrain, not the prop set, so they are built once
    // on the first variant and reused by every one that streams in later.
    this.clusterField ??= new ScatterClusterField({
      kind: 'rock',
      seed: resolveForestSeed(this.terrainView.worldStore),
      seedOffset: ROCK_CLUSTER_SEED_OFFSET,
      heightAt: (x, z) => this.terrainView.getCanonicalHeight(x, z),
      slopeSampleDistance: this.config.trees.habitat?.slopeSampleDistance ?? 4,
      config: this.config.rocks,
    });
    this.clusterField.localRevisionProvider = (x, z) => this.revisionTracker.signature(
      Math.floor(x / this.terrainView.chunkWorldSize), Math.floor(-z / this.terrainView.chunkWorldSize), 1);
    this.clusterField.preparedProvider = (x, z) => this.terrainView.preparedPlacement?.rockNode(x, z, this.clusterField.sampleSpacing);
    this.pathClearance ??= createPathClearanceField(this.terrainView, this.config);

    const settings = lodSettings(this.config);
    const capacity = instanceCapacity({
      residentRadius: settings.proxyRadius + 1,
      perChunk: this.config.rocks.perChunk,
    });
    this.snowCapCapacity = Math.max(this.snowCapCapacity, capacity);
    // These authored meshes are already compact enough for the complete rock
    // residency window. Keeping cloned authored parts in the proxy band avoids
    // reverting to the old textureless dodecahedron in the mid-ground.
    const newProxyPrototypes = [];
    for (let i = 0; i < newPrototypes.length; i += 1) {
      const prototype = newPrototypes[i];
      const geometry = proxyOverrides[i] ? bakeSnowNormal(proxyOverrides[i]) : prototype.geometry.clone();
      yield geometry;
      const material = inheritCoatCoverage(prototype.material, prototype.material.clone());
      yield material;
      newProxyPrototypes.push([{ geometry, material, kind: 'rock',
        instanceSurface: prototype.instanceSurface, instanceBiomeLook: prototype.instanceBiomeLook }]);
    }
    this.proxyPrototypes.push(...newProxyPrototypes);
    for (let i = 0; i < newPrototypes.length; i += 1) {
      this.snowCapGeometries.push(null);
      this.snowCapMeshes.push([]);
    }
    this.prototypeHeights.push(...newPrototypes.map((prototype) => {
      prototype.geometry.computeBoundingBox();
      return Math.max(
        0.1,
        prototype.geometry.boundingBox.max.y - prototype.geometry.boundingBox.min.y,
      );
    }));
    this.prototypeHeight = Math.max(...this.prototypeHeights);
    this.prototypeFootprints.push(...newPrototypes.map(({ geometry }) => Math.max(
      geometry.boundingBox.max.x - geometry.boundingBox.min.x,
      geometry.boundingBox.max.z - geometry.boundingBox.min.z,
    )));
    this.prototypeEllipses.push(...newPrototypes.map(({ geometry }) => {
      const sx = Math.max(0.1, geometry.boundingBox.max.x - geometry.boundingBox.min.x);
      const sz = Math.max(0.1, geometry.boundingBox.max.z - geometry.boundingBox.min.z);
      const mean = 0.5 * (sx + sz);
      return Object.freeze({ scaleX: sx / mean, scaleZ: sz / mean, ratio: Math.max(sx, sz) / Math.min(sx, sz) });
    }));
    this.meshes.push(...yield* iterateInstancedRenderers({
      root: this.root,
      partsByPrototype: newPrototypes.map((prototype) => [prototype]),
      renderer: this.terrainView.renderer,
      capacity,
      name: `stylized-rock-near-${firstNewPrototype}`,
      castShadow: true,
    }));
    this.proxyMeshes.push(...yield* iterateInstancedRenderers({
      root: this.root,
      partsByPrototype: newProxyPrototypes,
      renderer: this.terrainView.renderer,
      capacity,
      name: `stylized-rock-proxy-${firstNewPrototype}`,
      castShadow: false,
    }));
    this.prototypeRevision += 1;
  }

  beginFrame(timestamp) {
    if (this.manifestFrameTimestamp === timestamp) return;
    this.manifestFrameTimestamp = timestamp;
    this.manifestStore.flush();
  }

  update(timestamp, camera) {
    this.beginFrame(timestamp);
    if (this.disposed || this.prototypes.length === 0 || !this.terrainView.focusChunkKey || !camera) return;
    const focus = this.terrainView.focusChunk;
    const origin = this.terrainView.floatingOrigin.getState();
    this.instanceAnchor.place(this.root, origin);
    const settings = lodSettings(this.config);
    const renderRadius = settings.enabled ? settings.proxyRadius : this.config.rocks.residentRadius;
    const placementRadius = renderRadius + 1;
    const viewportHeight = this.terrainView.viewportHeight
      ?? this.terrainView.renderer.domElement.height ?? 1;
    const planKey = `${focus.chunkX}:${focus.chunkZ}:${this.revisionTracker.revision}:${viewportHeight}:${
      camera.fov}:${camera.zoom}:${this.prototypeRevision}`;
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
        regionalLayer: 'rock',
        protectedChunkRadius: this.config.enhancements?.regionalBudget?.protectedChunkRadius,
        continuous: this.config.enhancements?.continuousLodTransitions === true,
        publicationPending: publicationPending(this),
        radii: {
          meshRadius: settings.meshRadius,
          proxyRadius: settings.proxyRadius,
          impostorRadius: settings.proxyRadius,
          clusterRadius: settings.proxyRadius,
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
    const revisionSignature = this.revisionTracker.windowSignature(focus, placementRadius, 1);
    const updateKey = `${focus.chunkX}:${focus.chunkZ}:${revisionSignature}:${
      plan.signature
    }:${this.biomeAssetPalette?.revision ?? 0}:p${this.prototypeRevision}:m${minedRocks.revision}`;
    if (updateKey === this.lastUpdateKey && !this.pendingRebuild) return;
    if (this.pendingRebuild?.updateKey === updateKey) return;
    this.pendingRebuild = {
      key: `rock-lod:${updateKey}`,
      updateKey,
      focus: { ...focus },
      placementRadius,
      plan,
    };
  }

  applyPendingRebuild(shouldYield = null) {
    return stepViewRebuild(this, this.pendingRebuild, shouldYield,
      job => this.iterateRebuild(job.focus, job.placementRadius, job.plan));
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

  /**
   * Boulders gather into scree groups instead of scattering evenly: the cluster
   * field concentrates them into patches, and its slope term thins them on flat
   * meadow while letting them accumulate on broken ground.
   */
  createCandidateEvaluator() {
    if (!this.clusterField) return null;
    const blocksPath = this.pathClearance?.exclusion();
    return (candidate) => {
      if (blocksPath?.(candidate)) return null;
      const cluster = this.clusterField.sample(candidate.x, candidate.z);
      const regionalRocky = this.regionalCharacterField?.sampleChannel(
        candidate.x,
        candidate.z,
        'rocky',
      ) ?? 1;
      if (candidate.priority >= cluster.density * regionalRocky) return null;
      return {
        clusterId: cluster.clusterId,
        rockCoverage: cluster.coverage,
        rockEdge: cluster.edge,
        rockSlope: cluster.slope,
        regionalRocky,
      };
    };
  }

  manifestKey(chunkX, chunkZ) {
    // Called per chunk per frame: rebuild the joined key only when an input moved
    // (the tracker's revision bumps on every change to its signatures).
    const tracker = this.revisionTracker;
    const prototypeCount = this.prototypes.length;
    const cluster = this.clusterField?.signature ?? 'uniform';
    const regional = this.regionalCharacterField?.signature ?? 'uniform-regions';
    const rules = this.prototypeBiomeRulesSignature;
    const path = this.pathClearance?.signature ?? 'nopath';
    const palette = this.biomeAssetPalette?.revision ?? 0;
    const rivers = this.riverRocks.signature;
    const mined = minedRocks.revisionOf(`${chunkX}:${chunkZ}`);
    const memos = this.manifestKeyMemos ??= new Map();
    const memoKey = chunkX * 4294967296 + chunkZ;
    const memo = memos.get(memoKey);
    const trackable = typeof tracker.revision === 'number';
    if (trackable && memo !== undefined && memo.tracker === tracker && memo.revision === tracker.revision
        && memo.prototypeCount === prototypeCount && memo.cluster === cluster && memo.regional === regional
        && memo.rules === rules && memo.path === path && memo.palette === palette && memo.rivers === rivers && memo.mined === mined) {
      return memo.key;
    }
    const key = [tracker.signature(chunkX, chunkZ, 1), prototypeCount, cluster, regional, rules, path, palette, rivers, mined]
      .join('|');
    if (trackable) {
      if (memos.size >= 2048) memos.clear();
      memos.set(memoKey, { tracker, revision: tracker.revision, prototypeCount, cluster, regional, rules, path, palette,
        rivers, mined, key });
    }
    return key;
  }

  cachedManifestForChunk(chunkX, chunkZ) {
    return this.manifestStore.get(chunkX, chunkZ);
  }

  *resolveGroundPlacements(placements) {
    const heightAt = (x, z) => this.terrainView.getCanonicalHeight(x, z);
    const waterAt = (x, z) => staticWaterContactAt(this.terrainView, x, z);
    const resolved = [];
    for (const placement of placements) {
      yield;
      const footprint = this.prototypeFootprints[placement.prototypeIndex] ?? placement.radius * 2 / placement.scale;
      const fit = fitRockToGround(placement, footprint, heightAt);
      if (!fit) continue;
      resolved.push(Object.freeze({
        ...placement,
        height: fit.groundFitHeight,
        groundNormal: fit.groundNormal,
        surfaceData: Object.freeze(this.rockWeatheringSettings ? rockWaterContact(placement, footprint, waterAt) : [0, 0, 0]),
      }));
    }
    return resolved;
  }

  manifestOptions(chunkX, chunkZ) {
    return {
      kind: 'rock',
      chunkX,
      chunkZ,
      chunkSize: this.terrainView.worldStore.chunkSize,
      tileSize: this.terrainView.worldStore.tileSize,
      perChunk: this.config.rocks.perChunk,
      tileIds: this.config.rocks.tileIds,
      tileAt: (cellX, cellZ) => this.terrainView.tileMap.get(cellX, cellZ),
      heightAt: (x, z) => this.terrainView.getCanonicalHeight(x, z),
      prototypeCount: this.prototypes.length,
      prototypeIndexForRoll: (roll, tileId, x, z) => {
        const automaticIndex = this.prototypeIndexForRoll(roll, tileId, x, z);
        return this.biomeAssetPalette?.resolvePrototypeIndex({
          tileId,
          layerId: 'rocks',
          automaticIndex,
          prototypeIndicesByAsset: this.prototypeIndicesByAsset,
          roll,
        }) ?? automaticIndex;
      },
      minScale: this.config.rocks.minScale,
      maxScale: this.config.rocks.maxScale,
      radiusForScale: (scale) => this.config.rocks.radius * scale,
      candidateEvaluator: this.createCandidateEvaluator(),
    };
  }

  /** Beach pebbles on ground just above the sea in a chunk. */
  coastStonesForChunk(chunkX, chunkZ) {
    const seaLevel = this.terrainView.worldStore?.generator?.seaLevel;
    if (!this.coastStoneConfig.enabled || !Number.isFinite(seaLevel)) return (function* () { return []; })();
    const tileSize = this.terrainView.worldStore.tileSize;
    const options = this.manifestOptions(chunkX, chunkZ);
    return iterateCoastStones({
      chunkX,
      chunkZ,
      chunkSize: this.terrainView.worldStore.chunkSize,
      tileSize,
      seaLevel,
      heightAt: options.heightAt,
      prototypeIndexForRoll: (roll, x, z) => options.prototypeIndexForRoll(
        roll,
        options.tileAt(Math.floor(x / tileSize), Math.floor(-z / tileSize)),
        x,
        z,
      ),
      radiusForScale: options.radiusForScale,
      config: this.coastStoneConfig,
      coastalDistanceAt: (x, z) => this.oceanDistance.worldDistanceAt(x, z),
      blocked: this.pathClearance?.enabled ? (x, z, r = 0) => this.pathClearance.blocks(x, z, r) : null,
    });
  }

  /**
   * The weathering settings, plus the one water level this world has globally.
   *
   * Read at prototype-build time rather than stored, because the sea level arrives
   * with the imported world: a world imported after the view was built would
   * otherwise carry a splash line at whatever the sea was before it.
   */
  rockWeathering() {
    if (!this.rockWeatheringSettings) return null;
    const seaLevel = this.terrainView.worldStore?.generator?.seaLevel;
    return {
      settings: this.rockWeatheringSettings,
      seaLevel: Number.isFinite(seaLevel) ? seaLevel : null,
    };
  }

  /** Boulders sitting on the seabed in a chunk's shallows. */
  seabedRocksForChunk(chunkX, chunkZ) {
    const seaLevel = this.terrainView.worldStore?.generator?.seaLevel;
    if (!this.seabedRockConfig.enabled || !Number.isFinite(seaLevel)) return (function* () { return []; })();
    const tileSize = this.terrainView.worldStore.tileSize;
    const options = this.manifestOptions(chunkX, chunkZ);
    return iterateSeabedRocks({
      chunkX,
      chunkZ,
      chunkSize: this.terrainView.worldStore.chunkSize,
      tileSize,
      seaLevel,
      heightAt: options.heightAt,
      prototypeIndexForRoll: (roll, x, z) => options.prototypeIndexForRoll(
        roll,
        options.tileAt(Math.floor(x / tileSize), Math.floor(-z / tileSize)),
        x,
        z,
      ),
      radiusForScale: options.radiusForScale,
      config: this.seabedRockConfig,
    });
  }

  /** Bank stones, fall-lip boulders and plunge-pool blocks the rivers place in a chunk. */
  riverbankRocksForChunk(chunkX, chunkZ) {
    const chunkSize = this.terrainView.worldStore.chunkSize;
    const tileSize = this.terrainView.worldStore.tileSize;
    const rivers = this.riverbankConfig.enabled
      ? this.riverRocks.forChunk(chunkX, chunkZ, chunkSize, tileSize)
      : null;
    if (!rivers) return (function* () { return []; })();
    const options = this.manifestOptions(chunkX, chunkZ);
    return iterateRiverbankRocks({
      chunkX,
      chunkZ,
      chunkSize,
      tileSize,
      segments: rivers.segments,
      falls: rivers.falls,
      heightAt: options.heightAt,
      prototypeIndexForRoll: (roll, x, z) => options.prototypeIndexForRoll(
        roll,
        options.tileAt(Math.floor(x / tileSize), Math.floor(-z / tileSize)),
        x,
        z,
      ),
      radiusForScale: options.radiusForScale,
      blocked: this.pathClearance?.enabled ? (x, z, r = 0) => this.pathClearance.blocks(x, z, r) : null,
      config: this.riverbankConfig,
    });
  }

  /** Whether a prototype has the triangles to stand as a stone of a formation. */
  enlargesWell(index) {
    return geometryTriangles(this.prototypes[index]?.geometry) >= FORMATION_MIN_TRIANGLES;
  }

  /** Tors and outcrops of scaled-up stones, where the biome grows them (biome-looks `formations`). */
  formationRocksForChunk(chunkX, chunkZ) {
    const share = this.config.biomeLooks?.formations;
    if (!this.formationConfig.enabled || !share?.some((value) => value > 0)) return (function* () { return []; })();
    const tileSize = this.terrainView.worldStore.tileSize;
    const options = this.manifestOptions(chunkX, chunkZ);
    const tileAt = (x, z) => options.tileAt(Math.floor(x / tileSize), Math.floor(-z / tileSize));
    return iterateRockFormations({
      chunkX,
      chunkZ,
      chunkSize: this.terrainView.worldStore.chunkSize,
      tileSize,
      heightAt: options.heightAt,
      seaLevel: this.terrainView.worldStore?.generator?.seaLevel,
      shareAt: (x, z) => share[tileAt(x, z)] ?? 0,
      blocked: this.pathClearance?.enabled ? (x, z, r = 0) => this.pathClearance.blocks(x, z, r) : null,
      // Picked again from the same biome's stones, never from another's, until one is detailed enough to enlarge.
      prototypeIndexForRoll: (roll, x, z) => {
        const tileId = tileAt(x, z);
        const first = options.prototypeIndexForRoll(roll, tileId, x, z);
        let index = first;
        for (let pick = 1; pick < FORMATION_PICKS && !this.enlargesWell(index); pick += 1) {
          index = options.prototypeIndexForRoll((roll + pick * GOLDEN_SHARE) % 1, tileId, x, z);
        }
        return this.enlargesWell(index) ? index : first;
      },
      radiusForScale: options.radiusForScale,
      config: this.formationConfig,
    });
  }

  manifestForChunk(chunkX, chunkZ) {
    return this.manifestStore.request(chunkX, chunkZ);
  }

  prepareManifestForChunk(chunkX, chunkZ) {
    return this.manifestStore.request(chunkX, chunkZ);
  }

  *iterateRebuild(focus, placementRadius, plan) {
    PerfCounters.inc('rockRebuilds');
    const job = this.instanceRows.begin();
    const planByChunk = new Map(plan.entries.map((entry) => [`${entry.chunkX}:${entry.chunkZ}`, entry]));

    for (let chunkZ = focus.chunkZ - placementRadius;
      chunkZ <= focus.chunkZ + placementRadius;
      chunkZ += 1) {
      for (let chunkX = focus.chunkX - placementRadius;
        chunkX <= focus.chunkX + placementRadius;
        chunkX += 1) {
        const key = `${chunkX}:${chunkZ}`;
        let manifest;
        while ((manifest = this.manifestForChunk(chunkX, chunkZ)) === null) yield ITERATOR_PENDING;
        yield;
        yield* this.instanceRows.stageChunk(job, key, manifest, drawnRepresentations(planByChunk.get(key)));
      }
    }
    yield* this.instanceRows.stageRetired(job);

    yield;
    let counts;
    if (this.sceneryPublicationBudget) {
      const proposed = this.instanceAnchor.proposed(this.terrainView.floatingOrigin.getState());
      const publication = yield* this.instanceRows.prepareCommit(job, this.meshes, this.proxyMeshes, proposed);
      counts = yield* publication.publish(() => this.sceneryPublicationBudget);
      this.instanceAnchor.x = proposed.x;
      this.instanceAnchor.z = proposed.z;
    } else {
      this.instanceAnchor.follow(this.terrainView.floatingOrigin.getState());
      counts = this.instanceRows.commit(job, this.meshes, this.proxyMeshes, this.instanceAnchor);
    }
    this.instanceAnchor.place(this.root, this.terrainView.floatingOrigin.getState());
    this.syncNearSnowCaps();
    if (counts.manifestsChanged) {
      this.placements = this.instanceRows.placements();
      this.signature = placementSignature(this.placements);
    }
    PerfCounters.set('rockNearInstances', counts.near);
    PerfCounters.set('rockProxyInstances', counts.proxy);
    PerfCounters.set('rockPlacementInstances', this.placements.length);
    return true;
  }

  /**
   * Lazily publishes volumetric snow-cap + basal snowbank meshes ONLY for near-LOD
   * rock instances standing in snow country. Zero allocations and zero draws outside snow.
   */
  syncNearSnowCaps() {
    const prototypeCount = this.prototypes.length;
    if (prototypeCount === 0) return;
    const snowyNear = new Array(prototypeCount);
    let anySnowy = false;
    for (let index = 0; index < prototypeCount; index += 1) {
      const nearRows = this.instanceRows.storage[index]?.buckets?.near ?? [];
      let bucket = null;
      for (let i = 0; i < nearRows.length; i += 1) {
        const row = nearRows[i];
        const w = row.biomeLook?.[3] ?? 0;
        const snowGround = Math.floor(w / 4) / LOOK_SNOW_STEPS;
        if (snowGround >= SNOW_CAP_MIN_GROUND) {
          (bucket ??= []).push(row);
        }
      }
      if (bucket) {
        snowyNear[index] = bucket;
        anySnowy = true;
      } else {
        snowyNear[index] = [];
      }
    }
    if (!anySnowy && !this.snowCapMaterial) return;
    const burial = Math.max(0, Number(this.config.rocks?.burial) || 0);
    for (let index = 0; index < prototypeCount; index += 1) {
      if (snowyNear[index].length === 0 || this.snowCapMeshes[index]?.length) continue;
      const rockGeom = this.prototypes[index]?.geometry;
      if (!rockGeom) continue;
      rockGeom.computeBoundingBox();
      const { min, max } = rockGeom.boundingBox;
      const groundY = min.y + burial * Math.max(0.1, max.y - min.y);
      const capGeom = createRockSnowCapGeometry(rockGeom, { groundY });
      if (!capGeom) continue;
      this.snowCapGeometries[index] = capGeom;
      this.snowCapMaterial ??= createRockSnowCapMaterial({
        snowSource: 'biomeLook',
        ambientEffects: this.config?.ambientEffects,
      });
      const [meshes] = createInstancedRenderers({
        root: this.root,
        partsByPrototype: [[{
          geometry: capGeom,
          material: this.snowCapMaterial,
          kind: 'rock',
          instanceBiomeLook: true,
        }]],
        renderer: this.terrainView.renderer,
        capacity: Math.max(16, this.snowCapCapacity),
        name: `stylized-rock-snowcap-${index}`,
        castShadow: true,
        prototypeOffset: index,
      });
      this.snowCapMeshes[index] = meshes;
    }
    writeInstances(this.snowCapMeshes, snowyNear, this.instanceAnchor);
  }

  getPlacements() { return this.placements; }

  blockerSnapshotForChunk(x, z, halo = 1) {
    return this.manifestStore.blockerSnapshot(x, z, halo);
  }

  getBlockersForChunk(x, z, halo = 1) {
    return this.blockerSnapshotForChunk(x, z, halo)?.placements ?? null;
  }

  getPreparedBlockersForChunk(x, z, halo = 1) {
    return this.getBlockersForChunk(x, z, halo);
  }

  getSignature() {
    return this.signature;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelStagedViewRebuild(this);
    this.terrainView.scene.remove(this.root);
    disposeInstancedRenderers(this.root, this.meshes);
    disposeInstancedRenderers(this.root, this.proxyMeshes);
    disposeInstancedRenderers(this.root, this.snowCapMeshes);
    for (const geometry of this.snowCapGeometries) geometry?.dispose();
    this.snowCapGeometries.length = 0;
    this.snowCapMeshes.length = 0;
    this.snowCapMaterial?.dispose();
    this.snowCapMaterial = null;
    for (const prototype of this.prototypes) {
      prototype.geometry?.dispose();
      prototype.material?.dispose();
    }
    this.prototypes.length = 0;
    this.prototypeHeights.length = 0;
    this.prototypeFootprints.length = 0;
    this.oceanDistance?.cache.clear();
    disposePrototypeParts(this.proxyPrototypes);
    this.prototypeIndicesByAsset.clear();
    this.placements.length = 0;
    this.manifestStore.dispose();
    this.manifestCache.clear();
    this.pendingManifestBuilds.clear();
    this.placementsByChunk.clear();
    this.chunkLodStates.clear();
  }
}
