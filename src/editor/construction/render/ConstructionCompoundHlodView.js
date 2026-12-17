import { bakeProxyVertices, proxyMaterial } from '../../stylized/hlod/BakedProxyMaterial.js';
import * as THREE from 'three/webgpu';
import { vertexColor } from 'three/tsl';
import { disposeRenderableObject } from '../../../render/disposeRenderableObject.js';
import { stagedDrawPublication, WAIT_FOR_DRAW_PREPARATION } from '../../../render/preparation/StagedDrawPublication.js';
import { DRAW_PRIORITY } from '../../../render/preparation/DrawPreparationPriority.js';
import {
  projectedScreenErrorPixelsAt,
  wantsHlodProxyByScreenError,
} from '../../stylized/lod/projectedLod.js';
import { buildingShadeEmission } from '../../stylized/forest/foliageLight.js';
import { PerfCounters } from '../../performance/qa/PerfCounters.js';
import { HlodClusterCodec } from '../../../cache/HlodClusterCodec.js';
import { createHlodClusterCacheKey } from '../../../cache/HlodClusterRecipe.js';
import {
  COMPOUND_CELL_METERS,
  compileConstructionCompoundHlod,
  constructionCompoundCellForRecord,
} from '../compile/ConstructionCompoundHlod.js';
import { applyShellDetail } from './ConstructionShellDetail.js';

const WORLD_SPHERE_SCRATCH = { x: 0, y: 0, z: 0 };
const WORLD_AABB_SCRATCH = { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };

function serializeSemanticRecordRecipe(record) {
  return {
    id: record.id,
    revision: record.revision,
    dimensions: record.dimensions,
    styleKey: record.style?.key ?? null,
    path: record.path,
    features: ((record.features ?? record.path?.features) ?? []).filter(f => f.width >= 1.2 && f.height > 0.5),
  };
}

/**
 * Renders `L2` semantic compound HLOD shells for `256 m` (`2x2` WorldCell) groups of
 * construction walls and castles out to `maxRadiusMeters` (default `2,400 m`).
 */
export class ConstructionCompoundHlodView {
  constructor({
    terrainView,
    store,
    constructionView = null,
    derivedCache = null,
    hlodConfig = null,
    hlodCoordinator = null,
    horizonCuller = null,
  }) {
    this.terrainView = terrainView;
    this.floatingOrigin = terrainView.floatingOrigin;
    this.store = store;
    this.constructionView = constructionView;
    this.derivedCache = derivedCache ?? terrainView.worldStore?.derivedCache ?? null;
    this.hlodCoordinator = hlodCoordinator;
    this.horizonCuller = horizonCuller;

    const cfg = hlodConfig?.constructions ?? {};
    this.enabled = hlodConfig?.enabled !== false && cfg.enabled !== false;
    this.maxScreenErrorPixels = cfg.maxScreenErrorPixels ?? 5.0;
    this.maxRadiusMeters = cfg.maxRadiusMeters ?? 2400;
    this.hysteresisRatio = hlodConfig?.hysteresisRatio ?? 0.15;
    this.evalIntervalMs = 1000 / Math.max(1, hlodConfig?.evaluationHz ?? 20);

    this.root = new THREE.Group();
    this.root.name = 'construction-compound-hlods';
    terrainView.scene.add(this.root);

    this.bakedMaterials = hlodConfig?.options?.bakedMaterials;
    if (this.bakedMaterials) this.material = proxyMaterial(true);
    else {
      this.material = new THREE.MeshStandardNodeMaterial({
        vertexColors: true,
        roughness: 0.92,
        metalness: 0,
        side: THREE.DoubleSide,
        flatShading: true,
      });
      if (constructionView?.shellDetail) {
        applyShellDetail(this.material, constructionView.shellDetail);
      }
      const baseColor = vertexColor().rgb;
      this.material.colorNode = baseColor;
      this.material.emissiveNode = buildingShadeEmission(baseColor, { fill: 0.9, bounce: 1.0, ambient: false });
      this.material.name = 'construction-compound-hlod';
    }

    this.clusters = new Map(); // clusterId -> ClusterEntry
    this.recordToCluster = new Map(); // recordId -> clusterId
    this.coveredRecords = new Set(); // recordIds currently owned by visible L2 compound HLOD
    this.nextEvalAt = 0;
    this.dirty = true;
    this.disposed = false;

    this.unsubscribe = store.subscribe(change => this.onStoreChange(change));
    this.rebuildIndex();
  }

  /** True when `recordId` is currently rendered by its ready `L2` compound HLOD proxy. */
  coversRecord(recordId) {
    if (!this.enabled || this.disposed) return false;
    if (this.constructionView) {
      if (recordId === this.constructionView.selectedId
          || recordId === this.constructionView.previewedConstructionId) {
        return false;
      }
    }
    return this.coveredRecords.has(recordId);
  }

  rebuildIndex() {
    for (const cluster of this.clusters.values()) this.#disposeCluster(cluster);
    this.clusters.clear();
    this.recordToCluster.clear();
    this.coveredRecords.clear();
    for (const record of this.store.list()) {
      this.#indexRecord(record);
    }
    this.dirty = true;
  }

  onStoreChange(change) {
    if (change.kind === 'clear' || change.kind === 'replace') {
      this.rebuildIndex();
      return;
    }
    const prevClusterId = change.id ? this.recordToCluster.get(change.id) : null;
    if (prevClusterId) {
      const prev = this.clusters.get(prevClusterId);
      if (prev) {
        prev.recordIds.delete(change.id);
        this.#invalidateClusterBuild(prev);
        if (prev.recordIds.size === 0) {
          this.#disposeCluster(prev);
          this.clusters.delete(prevClusterId);
        }
      }
      this.recordToCluster.delete(change.id);
      this.coveredRecords.delete(change.id);
    }
    if (change.after) {
      this.#indexRecord(change.after);
    }
    this.dirty = true;
    if (this.constructionView) this.constructionView.lodDirty = true;
  }

  #indexRecord(record) {
    const cell = constructionCompoundCellForRecord(record, COMPOUND_CELL_METERS);
    if (!cell) return;
    let cluster = this.clusters.get(cell.clusterId);
    if (!cluster) {
      cluster = {
        clusterId: cell.clusterId,
        bx: cell.bx,
        bz: cell.bz,
        origin: cell.origin,
        recordIds: new Set(),
        generation: 0,
        state: 'idle', // idle | building | staging | ready | failed
        payload: null,
        mesh: null,
        stageJob: null,
        wantsProxy: false,
        occluded: false,
      };
      this.clusters.set(cell.clusterId, cluster);
    }
    cluster.recordIds.add(record.id);
    this.recordToCluster.set(record.id, cell.clusterId);
    this.#invalidateClusterBuild(cluster);
  }

  #invalidateClusterBuild(cluster) {
    cluster.generation += 1;
    cluster.stageJob?.return?.();
    cluster.stageJob = null;
    for (const id of cluster.recordIds) this.coveredRecords.delete(id);
    if (cluster.mesh) {
      disposeRenderableObject(cluster.mesh, { drawPreparation: this.terrainView?.drawPreparation ?? null });
      cluster.mesh = null;
    }
    this.hlodCoordinator?.unregisterProxyNode(cluster.clusterId);
    cluster.payload = null;
    cluster.state = 'idle';
  }

  #disposeCluster(cluster) {
    this.#invalidateClusterBuild(cluster);
  }

  rebase() {
    const origin = this.floatingOrigin.getState();
    for (const cluster of this.clusters.values()) {
      if (cluster.mesh) {
        cluster.mesh.position.set(cluster.origin.x - origin.x, 0, cluster.origin.z - origin.z);
      }
    }
  }

  async #buildClusterPayload(cluster) {
    const gen = cluster.generation;
    cluster.state = 'building';
    const records = [];
    for (const id of cluster.recordIds) {
      const r = this.store.get(id);
      if (r) records.push(r);
    }
    if (records.length === 0) {
      cluster.state = 'idle';
      return;
    }

    let cacheKey = null;
    if (this.derivedCache?.enabled) {
      try {
        cacheKey = await createHlodClusterCacheKey({
          kind: 'construction',
          clusterId: cluster.clusterId,
          generatorMetadata: this.terrainView.worldStore?.generator?.toMetadata?.() ?? null,
          baseTerrain: this.terrainView.worldStore?.baseTerrain ?? null,
          semanticInput: records.map(serializeSemanticRecordRecipe),
        });
        if (this.disposed || cluster.generation !== gen) return;
        const cached = await this.derivedCache.get(cacheKey, HlodClusterCodec);
        if (this.disposed || cluster.generation !== gen) return;
        if (cached) {
          PerfCounters.inc('constructionHlodDdcHits');
          this.#beginStageMesh(cluster, cached);
          return;
        }
      } catch {
        cacheKey = null;
      }
    }

    const t0 = performance.now();
    const payload = compileConstructionCompoundHlod({
      clusterId: cluster.clusterId,
      origin: cluster.origin,
      records,
      sampleHeight: (x, z) => this.terrainView.getCanonicalHeight?.(x, z) ?? 0,
    });
    const generateMs = performance.now() - t0;
    if (this.disposed || cluster.generation !== gen) return;
    if (!payload) {
      cluster.state = 'failed';
      return;
    }
    if (cacheKey && this.derivedCache?.enabled) {
      this.derivedCache.metrics?.recordGenerate(cacheKey.domain, generateMs);
      this.derivedCache.putAsync(cacheKey, payload, HlodClusterCodec, { generateMs });
    }
    this.#beginStageMesh(cluster, payload);
  }

  #beginStageMesh(cluster, payload) {
    cluster.payload = payload;
    cluster.state = 'staging';
    cluster.stageJob = this.#stageClusterJob(cluster, payload, cluster.generation);
  }

  *#stageClusterJob(cluster, payload, gen) {
    const geometry = new THREE.BufferGeometry();
    let published = false;
    let mesh = null;
    try {
      geometry.setAttribute('position', new THREE.BufferAttribute(payload.positions, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(payload.normals, 3));
      if (payload.colors) geometry.setAttribute('color', new THREE.BufferAttribute(payload.colors, 3));
      if (payload.uvs) geometry.setAttribute('uv', new THREE.BufferAttribute(payload.uvs, 2));
      geometry.setIndex(new THREE.BufferAttribute(payload.indices, 1));
      if (this.bakedMaterials) yield* bakeProxyVertices(geometry, true);
      geometry.boundingSphere = new THREE.Sphere(
        new THREE.Vector3().fromArray(payload.sphere.center),
        payload.sphere.radius,
      );
      yield;
      mesh = new THREE.Mesh(geometry, this.material);
      mesh.name = cluster.clusterId;
      const heightSpan = payload.aabb.maxY - payload.aabb.minY;
      mesh.castShadow = heightSpan >= 6.0;
      mesh.receiveShadow = true;
      const origin = this.floatingOrigin.getState();
      mesh.position.set(cluster.origin.x - origin.x, 0, cluster.origin.z - origin.z);
      yield* stagedDrawPublication(this.root, [mesh], this.terrainView?.drawPreparation ?? null, { priority: DRAW_PRIORITY.SPECULATIVE });
      if (this.disposed || cluster.generation !== gen) return;
      cluster.mesh = mesh;
      cluster.state = 'ready';
      this.root.add(mesh);
      published = true;
      this.hlodCoordinator?.registerProxyNode(cluster.clusterId, {
        children: [...cluster.recordIds].map(id => `construction:${id}`),
        domain: 'constructions',
        proxyReady: true,
        wantedByLod: true,
      });
      this.dirty = true;
      if (this.constructionView) this.constructionView.lodDirty = true;
      PerfCounters.inc('constructionCompoundHlodsInstalled');
    } finally {
      if (!published) {
        if (mesh) disposeRenderableObject(mesh, { drawPreparation: this.terrainView?.drawPreparation ?? null });
        else geometry.dispose();
      }
    }
  }

  advance(shouldYield = () => false) {
    if (!this.enabled || this.disposed) return;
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

  update(canonicalFocus, timestamp, camera, viewportHeight, shouldYield = () => false, hlodScale = 1) {
    if (!this.enabled || this.disposed || !camera || !(viewportHeight > 0)) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;
    this.advance(shouldYield);
    if (this.terrainView.interiorCells?.budget?.deferProxySelection(timestamp)) return;

    if (!this.dirty && timestamp < this.nextEvalAt) return;
    this.nextEvalAt = timestamp + this.evalIntervalMs;
    this.dirty = false;

    const origin = this.floatingOrigin.getState();
    const cameraCanonical = {
      x: camera.position.x + origin.x,
      y: camera.position.y,
      z: camera.position.z + origin.z,
    };

    let visibleProxies = 0;
    let coverageChanged = false;

    for (const cluster of this.clusters.values()) {
      const dist = Math.hypot(cluster.origin.x - canonicalFocus.x, cluster.origin.z - canonicalFocus.z);
      const inRange = dist <= this.maxRadiusMeters + COMPOUND_CELL_METERS;
      if (!inRange) {
        if (cluster.mesh) cluster.mesh.visible = false;
        for (const id of cluster.recordIds) {
          if (this.coveredRecords.delete(id)) coverageChanged = true;
        }
        continue;
      }

      if (cluster.state === 'idle') {
        const gen = cluster.generation;
        // Fire-and-forget: a throw would otherwise leave the cluster 'building' forever.
        this.#buildClusterPayload(cluster).catch(() => {
          if (cluster.generation === gen) cluster.state = 'failed';
        });
        continue;
      }
      if (cluster.state !== 'ready' || !cluster.mesh || !cluster.payload) continue;

      cluster.mesh.position.set(cluster.origin.x - origin.x, 0, cluster.origin.z - origin.z);
      const { sphere, aabb, geometricError } = cluster.payload;
      WORLD_SPHERE_SCRATCH.x = cluster.origin.x + sphere.center[0] - origin.x;
      WORLD_SPHERE_SCRATCH.y = sphere.center[1];
      WORLD_SPHERE_SCRATCH.z = cluster.origin.z + sphere.center[2] - origin.z;

      const pixelError = projectedScreenErrorPixelsAt(
        camera,
        WORLD_SPHERE_SCRATCH,
        sphere.radius,
        geometricError,
        viewportHeight,
      );
      const sseWantsProxy = wantsHlodProxyByScreenError({
        pixelError,
        maxScreenErrorPixels: this.maxScreenErrorPixels * hlodScale,
        previousProxy: cluster.wantsProxy,
        hysteresisRatio: this.hysteresisRatio,
      });

      // Check whether ConstructionView currently has EVERY record in this compound materialized & drawn.
      let allDetailResident = true;
      let anySelectedOrPreviewed = false;
      for (const id of cluster.recordIds) {
        if (this.constructionView) {
          if (id === this.constructionView.selectedId || id === this.constructionView.previewedConstructionId) {
            anySelectedOrPreviewed = true;
          }
          const entry = this.constructionView.entries.get(id);
          if (!entry) allDetailResident = false;
          if (this.hlodCoordinator) {
            if (entry) this.hlodCoordinator.onChildGpuReady(`construction:${id}`);
            else this.hlodCoordinator.onChildEvicting(`construction:${id}`);
          }
        } else {
          allDetailResident = false;
        }
      }

      const wantsProxy = !anySelectedOrPreviewed && (sseWantsProxy || !allDetailResident);
      cluster.wantsProxy = wantsProxy;

      let occluded = false;
      if (wantsProxy && this.horizonCuller) {
        WORLD_AABB_SCRATCH.minX = cluster.origin.x + aabb.minX;
        WORLD_AABB_SCRATCH.maxX = cluster.origin.x + aabb.maxX;
        WORLD_AABB_SCRATCH.minY = aabb.minY;
        WORLD_AABB_SCRATCH.maxY = aabb.maxY;
        WORLD_AABB_SCRATCH.minZ = cluster.origin.z + aabb.minZ;
        WORLD_AABB_SCRATCH.maxZ = cluster.origin.z + aabb.maxZ;
        occluded = this.horizonCuller.isBoxOccluded(cluster.clusterId, WORLD_AABB_SCRATCH, cameraCanonical);
      }
      cluster.occluded = occluded;

      if (this.hlodCoordinator) {
        this.hlodCoordinator.setProxyWanted(cluster.clusterId, wantsProxy);
        this.hlodCoordinator.setProxyOccluded(cluster.clusterId, occluded);
      }

      cluster.mesh.visible = wantsProxy && !occluded;
      if (cluster.mesh.visible) visibleProxies += 1;

      for (const id of cluster.recordIds) {
        if (wantsProxy) {
          if (!this.coveredRecords.has(id)) {
            this.coveredRecords.add(id);
            coverageChanged = true;
          }
        } else if (this.coveredRecords.delete(id)) {
          coverageChanged = true;
        }
      }
    }

    if (coverageChanged && this.constructionView) {
      this.constructionView.lodDirty = true;
    }
    PerfCounters.set('constructionCompoundHlodsVisible', visibleProxies);
  }

  dispose() {
    this.disposed = true;
    this.unsubscribe?.();
    for (const cluster of this.clusters.values()) this.#disposeCluster(cluster);
    this.clusters.clear();
    this.recordToCluster.clear();
    this.coveredRecords.clear();
    this.material.dispose();
    this.root.removeFromParent();
  }
}
