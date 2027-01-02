import * as THREE from 'three/webgpu';
import { disposeRenderableObject } from '../../../render/disposeRenderableObject.js';
import { PerfCounters } from '../../performance/qa/PerfCounters.js';
import { CellResidency } from '../lod/CellResidency.js';
import { InstanceAnchor } from '../lod/InstanceAnchor.js';
import {
  BRIDGE_CELL_METERS,
  bridgeDeckElevationAtT,
  bridgeDeckHeightAt,
  bridgesInCell,
  createBridgeTerrainSampler,
} from './pathBridgeField.js';
import { buildPathBridgesGeometry } from './pathBridgeGeometry.js';
import { PathBridgeMaterials } from './pathBridgeMaterial.js';

const MAX_CELL_CACHE = 512;
/** Where along a bridge the country's snow is read, as shares of its length. */
const SNOW_SAMPLES = Object.freeze([0, 0.25, 0.5, 0.75, 1]);

export class PathBridgeView {
  constructor({
    scene,
    terrainView,
    naturalTrail = null,
    sampler = null,
    groundSnowAt = null,
    cellMeters = BRIDGE_CELL_METERS,
    reachCells = 8,
    cellsPerFrame = 6,
    baseUrl = '/',
  }) {
    this.scene = scene ?? null;
    this.terrainView = terrainView ?? null;
    this.naturalTrail = naturalTrail;
    this.sampler = sampler ?? createBridgeTerrainSampler(terrainView);
    this.groundSnowAt = groundSnowAt;
    this.residency = new CellResidency({ cellMeters, reachCells, cellsPerFrame });
    this.cellCache = new Map();
    this.root = new THREE.Group();
    this.root.name = 'path-bridges';
    this.scene?.add(this.root);
    this.materials = new PathBridgeMaterials({ baseUrl });
    this.mesh = null;
    this.anchor = new InstanceAnchor();
  }

  getTrails() {
    return this.terrainView?.worldStore?.generator?.ensureTrailGrading?.() ?? null;
  }

  /** The snow of the level ground a bridge crosses, 0..1: its deck holds what a road there would. */
  snowOn(bridge) {
    if (!this.groundSnowAt) return 0;
    const samples = SNOW_SAMPLES.map((t) => this.groundSnowAt(bridge.startX + bridge.dirX * bridge.length * t,
      bridge.startZ + bridge.dirZ * bridge.length * t, bridgeDeckElevationAtT(bridge, t)));
    return samples.reduce((sum, snow) => sum + snow, 0) / samples.length;
  }

  resolveCell(cellX, cellZ) {
    const key = `${cellX}:${cellZ}`;
    if (this.cellCache.has(key)) return this.cellCache.get(key);
    const bridges = bridgesInCell(cellX, cellZ, this.sampler, {
      naturalTrail: this.naturalTrail,
      trails: this.getTrails(),
    }).map((bridge) => ({ ...bridge, snow: this.snowOn(bridge) }));
    if (this.cellCache.size >= MAX_CELL_CACHE) {
      this.cellCache.delete(this.cellCache.keys().next().value);
    }
    this.cellCache.set(key, bridges);
    return bridges;
  }

  /**
   * Returns the highest walkable bridge deck elevation at canonical `(worldX, worldZ)`,
   * or `null` when outside every bridge deck.
   */
  deckHeightAt(worldX, worldZ) {
    const step = this.residency.cellMeters;
    const cx = Math.floor(worldX / step);
    const cz = Math.floor(worldZ / step);
    let best = null;
    for (let dz = -1; dz <= 1; dz += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const bridges = this.resolveCell(cx + dx, cz + dz);
        for (const bridge of bridges) {
          const y = bridgeDeckHeightAt(bridge, worldX, worldZ);
          if (y !== null && (best === null || y > best)) best = y;
        }
      }
    }
    return best;
  }

  update(cameraWorld, shouldYield = () => false) {
    if (this.mesh && this.terrainView?.floatingOrigin) {
      this.anchor.place(this.root, this.terrainView.floatingOrigin.getState());
    }
    this.residency.refocus(cameraWorld.x, cameraWorld.z);
    if (this.residency.step((cx, cz) => this.resolveCell(cx, cz), shouldYield)) {
      this.write();
    }
  }

  write() {
    const origin = this.terrainView?.floatingOrigin?.getState?.() ?? { x: 0, z: 0 };
    this.anchor.follow(origin);
    this.anchor.place(this.root, origin);

    if (this.mesh) {
      disposeRenderableObject(this.mesh, { drawPreparation: this.terrainView?.drawPreparation });
      PerfCounters.inc('pathBridgeMeshesDisposed');
      this.mesh = null;
    }

    const bridges = [];
    for (const cellBridges of this.residency.values()) {
      for (const b of cellBridges) bridges.push(b);
    }
    if (!bridges.length) return;

    const geometry = buildPathBridgesGeometry(bridges, this.anchor.x ?? 0, this.anchor.z ?? 0);
    if (!geometry) return;

    this.materials.load();
    const mesh = new THREE.Mesh(geometry, this.materials.list);
    mesh.name = 'path-bridges-batch';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.terrainView?.drawPreparation?.register(mesh);
    this.root.add(mesh);
    this.mesh = mesh;
    PerfCounters.inc('pathBridgeMeshesCreated');
  }

  invalidate() {
    this.cellCache.clear();
    this.residency.cells.clear();
    this.residency.pending.length = 0;
    this.residency.focusKey = null;
    this.residency.dirty = true;
  }

  dispose() {
    if (this.mesh) {
      disposeRenderableObject(this.mesh, { drawPreparation: this.terrainView?.drawPreparation });
      PerfCounters.inc('pathBridgeMeshesDisposed');
      this.mesh = null;
    }
    this.materials.dispose();
    this.scene?.remove(this.root);
    this.cellCache.clear();
  }
}
