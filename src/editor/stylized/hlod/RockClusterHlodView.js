import { clusterOverrides, watchClusterEdits } from './ClusterEdits.js';
import { bakeProxyVertices, proxyMaterial } from './BakedProxyMaterial.js';
import { rockProxyIndices } from './RockProxyIndices.js';
import { clusterPublished } from './ProxyCoverage.js';
import { buildOnPreparedHeights } from './ClusterHeights.js';
import * as THREE from 'three/webgpu';
import { mx_noise_float, normalWorld, normalize, positionWorld, smoothstep, vertexColor } from 'three/tsl';
import { disposeRenderableObject } from '../../../render/disposeRenderableObject.js';
import { stagedDrawPublication, WAIT_FOR_DRAW_PREPARATION } from '../../../render/preparation/StagedDrawPublication.js';
import { DRAW_PRIORITY } from '../../../render/preparation/DrawPreparationPriority.js';
import {
  projectedScreenErrorPixelsAt,
  wantsHlodProxyByScreenError,
} from '../lod/projectedLod.js';
import { buildingShadeEmission } from '../forest/foliageLight.js';
import { PerfCounters } from '../../performance/qa/PerfCounters.js';
import { HlodClusterCodec } from '../../../cache/HlodClusterCodec.js';
import { createHlodClusterCacheKey } from '../../../cache/HlodClusterRecipe.js';
import { DEFAULT_ROCK_FORMATIONS } from '../rockFormations.js';
import { rockClusterHlodReady, rockClusterHlodSteps } from './RockClusterHlodBuilder.js';
import { SlicedHlodBuilds } from './SlicedHlodBuilds.js';

const WORLD_SPHERE_SCRATCH = { x: 0, y: 0, z: 0 };
const WORLD_AABB_SCRATCH = { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };

function createRockClusterMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({
    vertexColors: true,
    roughness: 0.93,
    metalness: 0.0,
    flatShading: true,
  });
  const p = positionWorld;
  const n = normalize(normalWorld);
  const strata = mx_noise_float(p.mul(0.08)).mul(0.16)
    .add(mx_noise_float(p.mul(0.35)).mul(0.07))
    .add(0.92);
  const upShade = smoothstep(-0.3, 0.85, n.y).mul(0.18).add(0.88);
  const shaded = vertexColor().rgb.mul(strata).mul(upShade);
  mat.colorNode = shaded;
  mat.emissiveNode = buildingShadeEmission(shaded, { fill: 0.75, bounce: 0.85, ambient: false });
  mat.name = 'rock-cluster-hlod';
  return mat;
}

/**
 * Streams and renders `2x2` WorldCell (`256 m`) simplified rock outcrop HLOD proxies
 * beyond the instanced near-rock residency ring out to `maxRadiusMeters` (`2,000 m`).
 */
export class RockClusterHlodView {
  constructor({
    terrainView,
    stylizedConfig,
    stylizedSurface = null,
    derivedCache = null,
    hlodConfig = null,
    hlodCoordinator = null,
    horizonCuller = null,
  }) {
    this.terrainView = terrainView;
    this.floatingOrigin = terrainView.floatingOrigin;
    this.stylizedConfig = stylizedConfig;
    this.stylizedSurface = stylizedSurface;
    this.derivedCache = derivedCache ?? terrainView.worldStore?.derivedCache ?? null;
    this.hlodCoordinator = hlodCoordinator;
    this.options = hlodConfig?.options;
    this.horizonCuller = horizonCuller;

    const cfg = hlodConfig?.geology ?? {};
    this.enabled = hlodConfig?.enabled !== false
      && cfg.enabled !== false
      && stylizedConfig?.rocks?.enabled !== false;
    this.cellSizeMeters = terrainView.chunkWorldSize ?? 128;
    this.clusterCells = Math.max(1, cfg.clusterCells ?? 2);
    this.clusterMeters = this.clusterCells * this.cellSizeMeters;
    this.maxScreenErrorPixels = cfg.maxScreenErrorPixels ?? 7.0;
    this.maxRadiusMeters = cfg.maxRadiusMeters ?? 2000;
    this.hysteresisRatio = hlodConfig?.hysteresisRatio ?? 0.15;
    this.evalIntervalMs = 1000 / Math.max(1, hlodConfig?.evaluationHz ?? 20);

    const rockLod = stylizedConfig?.lod?.rock ?? stylizedConfig?.rocks?.lod;
    const nearRockRings = (stylizedConfig?.lod?.enabled ?? rockLod?.enabled) ? (rockLod?.proxyRadius ?? 3) : (stylizedConfig?.rocks?.residentRadius ?? 2);
    this.nearRockRadiusChunks = nearRockRings;

    this.root = new THREE.Group();
    this.root.name = 'rock-cluster-hlods';
    terrainView.scene.add(this.root);
    this.material = this.options?.bakedMaterials ? proxyMaterial() : createRockClusterMaterial();

    this.clusters = new Map(); // clusterKey ("bx:bz") -> ClusterRecord
    this.buildQueue = [];
    this.buildingCount = 0;
    this.builds = new SlicedHlodBuilds();
    this.nextEvalAt = 0;
    this.epoch = 0;
    this.lastBaseRevision = terrainView.worldStore?.baseTerrainRevision ?? 0;
    this.disposed = false;
    const formations = stylizedConfig?.rocks?.formations ?? DEFAULT_ROCK_FORMATIONS;
    this.editMargin = (formations.maxRadius ?? 0) + (formations.cellMeters ?? 0);
    if (this.enabled) {
      this.unsubscribeEdits = watchClusterEdits(terrainView.worldStore, this.clusterMeters, this.editMargin, (x, z) => {
        const key = `${x}:${z}`;
        const cluster = this.clusters.get(key);
        if (!cluster) return;
        this.#disposeCluster(cluster);
        this.clusters.delete(key);
        this.nextEvalAt = 0;
      }, () => this.reset());
    }
  }

  reset() {
    this.epoch += 1;
    this.buildQueue.length = 0;
    for (const cluster of this.clusters.values()) {
      this.#disposeCluster(cluster);
    }
    this.clusters.clear();
    this.nextEvalAt = 0;
  }

  #disposeCluster(cluster) {
    this.builds.cancel(cluster.key);
    cluster.stageJob?.return?.();
    cluster.stageJob = null;
    if (cluster.mesh) {
      disposeRenderableObject(cluster.mesh, { drawPreparation: this.terrainView?.drawPreparation ?? null });
      cluster.mesh = null;
    }
    this.hlodCoordinator?.unregisterProxyNode(cluster.clusterId);
  }

  #isCoveredByNearRockRing(bx, bz, focusChunk) {
    if (!focusChunk) return false;
    const startCx = bx * this.clusterCells;
    const startCz = bz * this.clusterCells;
    for (let dz = 0; dz < this.clusterCells; dz += 1) {
      for (let dx = 0; dx < this.clusterCells; dx += 1) {
        const cx = startCx + dx;
        const cz = startCz + dz;
        const dist = Math.max(Math.abs(cx - focusChunk.chunkX), Math.abs(cz - focusChunk.chunkZ));
        if (dist > this.nearRockRadiusChunks) return false;
      }
    }
    return !this.options?.publishedHandoff
      || clusterPublished(this.stylizedSurface, false, bx, bz, this.clusterCells);
  }

  async #runBuild(cluster, epoch) {
    this.buildingCount += 1;
    try {
      const store = this.terrainView.worldStore;
      const tileSize = store?.tileSize ?? 2;
      const formationConfig = this.stylizedConfig?.rocks?.formations ?? DEFAULT_ROCK_FORMATIONS;
      const biomeLooks = this.stylizedConfig?.biomeLooks ?? null;
      const snowBand = this.terrainView.macroFarTerrain?.farConfig ?? null;
      const seaLevel = store?.generator?.seaLevel ?? -1.5;

      let cacheKey = null;
      if (this.derivedCache?.enabled && store?.generator) {
        try {
          cacheKey = await createHlodClusterCacheKey({
            kind: 'geology',
            clusterId: cluster.clusterId,
            generatorMetadata: store.generator.toMetadata?.() ?? null,
            baseTerrain: store.baseTerrain ?? null,
            terrainOverrides: clusterOverrides(store, cluster.bx, cluster.bz, this.clusterMeters, this.editMargin),
            configInput: {
              clusterMeters: this.clusterMeters,
              formations: formationConfig,
              seaLevel,
            },
          });
          if (this.disposed || this.epoch !== epoch || this.clusters.get(cluster.key) !== cluster) return;
          const cached = await this.derivedCache.get(cacheKey, HlodClusterCodec);
          if (this.disposed || this.epoch !== epoch || this.clusters.get(cluster.key) !== cluster) return;
          if (cached) {
            if (this.options?.publishedHandoff) await rockClusterHlodReady;
            if (this.disposed || this.epoch !== epoch || this.clusters.get(cluster.key) !== cluster) return;
            PerfCounters.inc('rockClusterHlodDdcHits');
            this.#beginStaging(cluster, cached, epoch);
            return;
          }
        } catch {
          cacheKey = null;
        }
      }

      await rockClusterHlodReady;
      if (this.disposed || this.epoch !== epoch || this.clusters.get(cluster.key) !== cluster) return;
      const { value: payload, cpuMs: generateMs } = await buildOnPreparedHeights({
        builds: this.builds,
        key: cluster.key,
        steps: rockClusterHlodSteps,
        store,
        isCurrent: () => !this.disposed && this.epoch === epoch && this.clusters.get(cluster.key) === cluster,
        options: {
          bx: cluster.bx,
          bz: cluster.bz,
          clusterMeters: this.clusterMeters,
          formationConfig,
          seaLevel,
          sampleHeight: (x, z) => this.terrainView.getCanonicalHeight(x, z),
          sampleTileId: (x, z) => this.terrainView.tileMap?.get(Math.floor(x / tileSize), Math.floor(-z / tileSize)) ?? 0,
          biomeLooks,
          snowBand,
        },
      });
      if (this.disposed || this.epoch !== epoch || this.clusters.get(cluster.key) !== cluster) return;

      if (!payload) {
        cluster.state = 'empty';
        return;
      }
      if (cacheKey && this.derivedCache?.enabled) {
        this.derivedCache.metrics?.recordGenerate(cacheKey.domain, generateMs);
        this.derivedCache.putAsync(cacheKey, payload, HlodClusterCodec, { generateMs });
      }
      this.#beginStaging(cluster, payload, epoch);
    } catch {
      if (this.epoch === epoch) cluster.state = 'empty';
    } finally {
      this.buildingCount = Math.max(0, this.buildingCount - 1);
    }
  }

  #beginStaging(cluster, payload, epoch) {
    cluster.payload = payload;
    cluster.state = 'staging';
    cluster.stageJob = this.#stageJob(cluster, payload, epoch);
  }

  *#stageJob(cluster, payload, epoch) {
    const geometry = new THREE.BufferGeometry();
    let published = false;
    let mesh = null;
    try {
      geometry.setAttribute('position', new THREE.BufferAttribute(payload.positions, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(payload.normals, 3));
      if (payload.colors) geometry.setAttribute('color', new THREE.BufferAttribute(payload.colors, 3));
      const ranges = this.options?.publishedHandoff ? rockProxyIndices(payload, this.options.rockIndexRatio) : null;
      geometry.setIndex(new THREE.BufferAttribute(ranges?.combined ?? payload.indices, 1));
      geometry.setDrawRange(0, payload.indices.length);
      cluster.ranges = ranges;
      geometry.boundingSphere = new THREE.Sphere(
        new THREE.Vector3().fromArray(payload.sphere.center),
        payload.sphere.radius,
      );
      yield;
      if (this.options?.bakedMaterials) yield* bakeProxyVertices(geometry);
      mesh = new THREE.Mesh(geometry, this.material);
      mesh.name = cluster.clusterId;
      const heightSpan = payload.aabb.maxY - payload.aabb.minY;
      mesh.castShadow = heightSpan >= 10.0;
      mesh.receiveShadow = true;
      const origin = this.floatingOrigin.getState();
      mesh.position.set(payload.origin.x - origin.x, 0, payload.origin.z - origin.z);
      yield* stagedDrawPublication(this.root, [mesh], this.terrainView?.drawPreparation ?? null, { priority: DRAW_PRIORITY.SPECULATIVE });
      if (this.disposed || this.epoch !== epoch || this.clusters.get(cluster.key) !== cluster) return;
      cluster.mesh = mesh;
      cluster.state = 'ready';
      this.nextEvalAt = 0;
      this.root.add(mesh);
      published = true;
      const childKeys = [];
      for (let dz = 0; dz < this.clusterCells; dz += 1) {
        for (let dx = 0; dx < this.clusterCells; dx += 1) {
          childKeys.push(`rock-cell:${cluster.bx * this.clusterCells + dx}:${cluster.bz * this.clusterCells + dz}`);
        }
      }
      this.hlodCoordinator?.registerProxyNode(cluster.clusterId, {
        children: childKeys,
        domain: 'geology',
        proxyReady: true,
        wantedByLod: true,
      });
      PerfCounters.inc('rockClusterHlodsInstalled');
    } finally {
      if (!published) {
        if (mesh) disposeRenderableObject(mesh, { drawPreparation: this.terrainView?.drawPreparation ?? null });
        else geometry.dispose();
      }
    }
  }

  advance(shouldYield = () => false) {
    if (!this.enabled || this.disposed) return;
    while (this.buildingCount < 2 && this.buildQueue.length > 0 && !shouldYield()) {
      const next = this.buildQueue.shift();
      if (next && next.state === 'queued' && this.clusters.get(next.key) === next) {
        next.state = 'building';
        this.#runBuild(next, this.epoch);
      }
    }
    if (!this.builds.advance(shouldYield)) return;
    for (const cluster of this.clusters.values()) {
      if (cluster.state !== 'staging' || !cluster.stageJob) continue;
      while (!shouldYield()) {
        const step = cluster.stageJob.next();
        if (step.done) {
          cluster.stageJob = null;
          break;
        }
        if (step.value === WAIT_FOR_DRAW_PREPARATION) return;
      }
      if (shouldYield()) return;
    }
  }

  update(canonicalFocus, timestamp, camera, viewportHeight, shouldYield = () => false, scale = 1) {
    if (!this.enabled || this.disposed || !camera || !(viewportHeight > 0)) {
      this.root.visible = false;
      return;
    }
    const baseRev = this.terrainView.worldStore?.baseTerrainRevision ?? 0;
    if (baseRev !== this.lastBaseRevision) {
      this.lastBaseRevision = baseRev;
      this.reset();
    }
    this.root.visible = true;
    this.advance(shouldYield);
    if (this.terrainView.interiorCells?.budget?.deferProxySelection(timestamp)) return;

    const origin = this.floatingOrigin.getState();
    for (const cluster of this.clusters.values()) {
      if (cluster.mesh && cluster.payload) {
        cluster.mesh.position.set(cluster.payload.origin.x - origin.x, 0, cluster.payload.origin.z - origin.z);
      }
    }

    if (timestamp < this.nextEvalAt) return;
    this.nextEvalAt = timestamp + this.evalIntervalMs;

    const centerBx = Math.floor(canonicalFocus.x / this.clusterMeters);
    const centerBz = Math.floor(-canonicalFocus.z / this.clusterMeters);
    const ringRadius = Math.ceil(this.maxRadiusMeters / this.clusterMeters);

    for (const [key, cluster] of this.clusters) {
      const dist = Math.hypot(
        (cluster.bx + 0.5) * this.clusterMeters - canonicalFocus.x,
        -(cluster.bz + 0.5) * this.clusterMeters - canonicalFocus.z,
      );
      if (dist > this.maxRadiusMeters + this.clusterMeters) {
        this.#disposeCluster(cluster);
        this.clusters.delete(key);
      }
    }

    const focusChunk = this.terrainView.focusChunk;
    const newCandidates = [];
    for (let dz = -ringRadius; dz <= ringRadius; dz += 1) {
      for (let dx = -ringRadius; dx <= ringRadius; dx += 1) {
        const bx = centerBx + dx;
        const bz = centerBz + dz;
        const cx = (bx + 0.5) * this.clusterMeters;
        const cz = -(bz + 0.5) * this.clusterMeters;
        const dist = Math.hypot(cx - canonicalFocus.x, cz - canonicalFocus.z);
        if (dist > this.maxRadiusMeters) continue;
        const key = `${bx}:${bz}`;
        if (this.clusters.has(key)) continue;
        if (this.#isCoveredByNearRockRing(bx, bz, focusChunk)) continue;
        newCandidates.push({ bx, bz, key, dist });
      }
    }
    if (newCandidates.length > 0) {
      newCandidates.sort((a, b) => a.dist - b.dist);
      for (const cand of newCandidates) {
        const record = {
          key: cand.key,
          bx: cand.bx,
          bz: cand.bz,
          clusterId: `hlod:geology:L1:${cand.bx}:${cand.bz}`,
          state: 'queued',
          payload: null,
          mesh: null,
          stageJob: null,
          wantsProxy: true,
        };
        this.clusters.set(cand.key, record);
        this.buildQueue.push(record);
      }
    }

    const cameraCanonical = {
      x: camera.position.x + origin.x,
      y: camera.position.y,
      z: camera.position.z + origin.z,
    };
    let visibleCount = 0;

    for (const cluster of this.clusters.values()) {
      if (cluster.state !== 'ready' || !cluster.mesh || !cluster.payload) continue;
      const nearCovered = this.#isCoveredByNearRockRing(cluster.bx, cluster.bz, focusChunk);
      const { sphere, aabb, geometricError, origin: cOrigin } = cluster.payload;
      WORLD_SPHERE_SCRATCH.x = cOrigin.x + sphere.center[0] - origin.x;
      WORLD_SPHERE_SCRATCH.y = sphere.center[1];
      WORLD_SPHERE_SCRATCH.z = cOrigin.z + sphere.center[2] - origin.z;

      const pixelError = projectedScreenErrorPixelsAt(
        camera,
        WORLD_SPHERE_SCRATCH,
        sphere.radius,
        cluster.ranges?.error ?? geometricError,
        viewportHeight,
      );
      const sseWants = wantsHlodProxyByScreenError({
        pixelError,
        maxScreenErrorPixels: this.maxScreenErrorPixels * scale,
        previousProxy: cluster.coarse,
        hysteresisRatio: this.hysteresisRatio,
      });

      const wantsProxy = !nearCovered;
      const ranges = cluster.ranges;
      if (ranges && cluster.coarse !== sseWants) {
        cluster.coarse = sseWants;
        cluster.mesh.geometry.setDrawRange(sseWants ? ranges.count : 0, sseWants ? ranges.reduced : ranges.count);
      }
      cluster.wantsProxy = wantsProxy;

      let occluded = false;
      if (wantsProxy && this.horizonCuller) {
        WORLD_AABB_SCRATCH.minX = cOrigin.x + aabb.minX;
        WORLD_AABB_SCRATCH.maxX = cOrigin.x + aabb.maxX;
        WORLD_AABB_SCRATCH.minY = aabb.minY;
        WORLD_AABB_SCRATCH.maxY = aabb.maxY;
        WORLD_AABB_SCRATCH.minZ = cOrigin.z + aabb.minZ;
        WORLD_AABB_SCRATCH.maxZ = cOrigin.z + aabb.maxZ;
        occluded = this.horizonCuller.isBoxOccluded(cluster.clusterId, WORLD_AABB_SCRATCH, cameraCanonical);
      }

      if (this.hlodCoordinator) {
        for (let dz = 0; dz < this.clusterCells; dz += 1) {
          for (let dx = 0; dx < this.clusterCells; dx += 1) {
            const childId = `rock-cell:${cluster.bx * this.clusterCells + dx}:${cluster.bz * this.clusterCells + dz}`;
            if (nearCovered) this.hlodCoordinator.onChildGpuReady(childId);
            else this.hlodCoordinator.onChildEvicting(childId);
          }
        }
        this.hlodCoordinator.setProxyWanted(cluster.clusterId, wantsProxy);
        this.hlodCoordinator.setProxyOccluded(cluster.clusterId, occluded);
      }

      cluster.mesh.visible = wantsProxy && !occluded;
      if (cluster.mesh.visible) visibleCount += 1;
    }

    PerfCounters.set('rockClusterHlodsVisible', visibleCount);
  }

  dispose() {
    this.disposed = true;
    this.unsubscribeEdits?.();
    this.reset();
    this.material.dispose();
    this.root.removeFromParent();
  }
}
