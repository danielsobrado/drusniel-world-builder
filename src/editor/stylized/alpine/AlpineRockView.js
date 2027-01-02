import * as THREE from 'three/webgpu';
import { CELL_PENDING, CellResidency } from '../lod/CellResidency.js';
import { InstanceDirtySpan, admitInstancePublication } from '../lod/InstanceDirtySpan.js';
import { GeologyLodBatches } from '../lod/GeologyLodBatches.js';
import { InstanceAnchor } from '../lod/InstanceAnchor.js';
import { createPathClearanceField } from '../TreeManifestStore.js';
import { ALPINE_CELL_METERS, ALPINE_ROCK_KINDS, alpineRocksInCell } from './alpineRockField.js';
import { createAlpineRockGeometry } from './alpineRockGeometry.js';
import { createAlpineRockMaterial } from './AlpineRockMaterial.js';
import { createRockSnowCapGeometry } from '../snow/RockSnowCapGeometry.js';
import { createRockSnowCapMaterial } from '../snow/RockSnowCapMaterial.js';
import { minedRocks } from '../../mining/MinedRocks.js';

/** Minimum regional snow cover (0..1) before near alpine crags mount volumetric snow caps. */
const SNOW_CAP_MIN = 0.35;
/** Unit-rock ground line matching `AlpineRockMaterial.js` (`0.5 - BURIAL` below centre). */
const SNOW_CAP_GROUND_Y = -0.15;

/** Inside the near terrain: past it the far mesh is too coarse to stand a rock on. */
const REACH_CELLS = 7;
const CELLS_PER_FRAME = 10;
const CAPACITY = 360;
/** Ground below this height needs a snowy or craggy biome (biome-looks `crags`) to grow these. */
const ALPINE_HEIGHT = 550;
const COLD_GROUND_SNOW = 0.5;
const SLOPE_STEP_METERS = 3;
const MACRO_SLOPE_STEP_METERS = 40;
/** Share of a rock's height left in the ground, so it breaks out rather than sits on it. */
const BURIAL = 0.35;
const UP = new THREE.Vector3(0, 1, 0);
/** Snow on a crag where neither its biome nor its height carries any: none. */
const NO_SNOW_BAND = Object.freeze({ snowLine: Infinity, snowFade: 1 });
const scratch = new THREE.Object3D();
const normal = new THREE.Vector3();
const spin = new THREE.Quaternion();

/** Stands a unit rock in the ground at its place, less the origin: what is drawn and what is solid alike. */
export function placeAlpineRock(target, rock, origin) {
  target.position.set(rock.x - origin.x, rock.y + rock.scale * rock.stretch * (0.5 - (rock.burial ?? BURIAL)), rock.z - origin.z);
  // Half way to the slope: crags lean with the mountain without lying flat on it.
  const tilt = rock.tiltFactor ?? 0.5;
  normal.set(-rock.dx * tilt, 1, -rock.dz * tilt).normalize();
  target.quaternion.setFromUnitVectors(UP, normal).multiply(spin.setFromAxisAngle(UP, rock.yaw));
  target.scale.set(rock.scale, rock.scale * rock.stretch, rock.scale);
  target.updateMatrix();
}

/** Crags and boulder clusters round the player: one instanced draw per shape, nothing until one is near. */
export class AlpineRockView {
  constructor({
    scene,
    terrainView,
    snowGroundByTile,
    cragsByTile = [],
    seaLevel,
    snowBand = NO_SNOW_BAND,
    config = null,
    pathClearance = null,
  }) {
    this.terrainView = terrainView;
    this.floatingOrigin = terrainView.floatingOrigin;
    this.snowGroundByTile = snowGroundByTile;
    this.cragsByTile = cragsByTile;
    this.seaLevel = seaLevel;
    this.snowBand = snowBand;
    this.pathClearance = pathClearance
      ?? (config && terrainView?.tileMap ? createPathClearanceField(terrainView, config) : null);
    this.root = new THREE.Group();
    this.root.name = 'alpine-rocks';
    scene.add(this.root);
    this.anchor = new InstanceAnchor();
    this.meshes = [];
    this.farGeometries = new Map();
    this.snowCapMaterial = null;
    this.snowCapMeshes = [];
    this.lodBatches = new GeologyLodBatches({ enabled: config?.enhancements?.geologyLod, kinds: ALPINE_ROCK_KINDS, cellMeters: ALPINE_CELL_METERS, admission: config?.enhancements?.regionalGeologyAdmission ? config.enhancements.geologyAdmissionBudget : null });
    this.publicationPending = false;
    this.residency = new CellResidency({ cellMeters: ALPINE_CELL_METERS, reachCells: REACH_CELLS, cellsPerFrame: CELLS_PER_FRAME, progressive: true });
    this.ground = (x, z) => this.groundAt(x, z);
    this.resolve = (cellX, cellZ) => this.resolveCell(cellX, cellZ);
    this.releaseMined = minedRocks.subscribe((id) => { if (id.startsWith('crag:')) this.publicationPending = true; });
  }

  groundAt(x, z) {
    const view = this.terrainView;
    const height = view.getCanonicalHeight(x, z);
    const size = view.worldStore.tileSize;
    const tile = view.worldStore.getTile(Math.floor(x / size), Math.floor(-z / size));
    const roadTileId = view.roadTileId ?? this.pathClearance?.roadTileId;
    const isRoad = roadTileId !== undefined && tile === roadTileId;
    const biomeSnow = this.snowGroundByTile[tile] ?? 0;
    const rocky = biomeSnow >= COLD_GROUND_SNOW || this.cragsByTile[tile] === 1;
    const allowed = !isRoad && height > this.seaLevel + 1 && (height >= ALPINE_HEIGHT || rocky);
    if (!allowed) return { allowed, slope: 0, height };
    // The terrain's own two sources (SnowAccumulation): the biome's ground snow and the altitude band.
    const { snowLine, snowFade } = this.snowBand;
    const snow = Math.max(biomeSnow, THREE.MathUtils.smoothstep(height, snowLine, snowLine + snowFade));
    const dx = (view.getCanonicalHeight(x + SLOPE_STEP_METERS, z) - height) / SLOPE_STEP_METERS;
    const dz = (view.getCanonicalHeight(x, z + SLOPE_STEP_METERS) - height) / SLOPE_STEP_METERS;
    const slope = Math.hypot(dx, dz);
    const hE = view.getCanonicalHeight(x + MACRO_SLOPE_STEP_METERS, z);
    const hW = view.getCanonicalHeight(x - MACRO_SLOPE_STEP_METERS, z);
    const hN = view.getCanonicalHeight(x, z + MACRO_SLOPE_STEP_METERS);
    const hS = view.getCanonicalHeight(x, z - MACRO_SLOPE_STEP_METERS);
    const macroSlope = Math.hypot(
      (hE - hW) / (2 * MACRO_SLOPE_STEP_METERS),
      (hN - hS) / (2 * MACRO_SLOPE_STEP_METERS),
    );
    const surroundHeight = (hE + hW + hN + hS) * 0.25;
    const concavity = surroundHeight - height;
    const elevationStrength = THREE.MathUtils.smoothstep(height, this.seaLevel + 140, ALPINE_HEIGHT + 80);
    const macroReliefStrength = THREE.MathUtils.smoothstep(macroSlope, 0.22, 0.65);
    const biomeCragBoost = this.cragsByTile[tile] === 1 ? 0.25 : 0;
    const mountainFactor = THREE.MathUtils.clamp(
      Math.max(macroReliefStrength, elevationStrength * 0.85) + biomeCragBoost * macroReliefStrength,
      0,
      1,
    );
    const screeFactor = THREE.MathUtils.clamp(
      THREE.MathUtils.smoothstep(concavity, 1.5, 11) * THREE.MathUtils.smoothstep(macroSlope, 0.14, 0.55)
      + THREE.MathUtils.smoothstep(slope, 0.28, 0.72) * mountainFactor * 0.45,
      0,
      1,
    );
    return { allowed, slope, height, dx, dz, snow, mountainFactor, screeFactor };
  }

  resolveCell(cellX, cellZ) {
    // The jitter, cluster spread and slope taps fit inside this cell plus one page.
    // Never let decorative rocks trigger the generator's synchronous water fields.
    const view = this.terrainView;
    const chunkMeters = view.worldStore.chunkSize * view.worldStore.tileSize;
    if (view.preparedPlacement && !view.preparedPlacement.ensureChunk(
      Math.floor((cellX + 0.5) * ALPINE_CELL_METERS / chunkMeters),
      Math.floor(-(cellZ + 0.5) * ALPINE_CELL_METERS / chunkMeters), 1, 0,
    )) return CELL_PENDING;
    const rocks = alpineRocksInCell(cellX, cellZ, this.ground);
    if (!rocks) return null;
    const kept = [];
    for (const rock of rocks) {
      if (this.pathClearance?.blocks(rock.x, rock.z, rock.scale * 0.85)) continue;
      const ground = this.groundAt(rock.x, rock.z);
      if (!ground.allowed) continue;
      rock.y = ground.height;
      rock.dx = ground.dx ?? 0;
      rock.dz = ground.dz ?? 0;
      rock.snow = ground.snow ?? 0;
      // Its place in the cell, counted before any of them is mined, names it for good.
      rock.id = `crag:${cellX}:${cellZ}:${kept.length}`;
      kept.push(rock);
    }
    return kept.length ? kept : null;
  }

  /** The rocks of a cell whether or not it is drawn yet: null for none, `CELL_PENDING` while its ground is made. */
  rocksInCell(cellX, cellZ) {
    const drawn = this.residency.cells.get(`${cellX}:${cellZ}`);
    return drawn === undefined ? this.resolveCell(cellX, cellZ) : drawn;
  }

  /** Sculpts the shapes one at a time, so the first one near does not hold a frame for all of them. */
  ensureMeshes(shouldYield = () => false) {
    const material = this.meshes[0]?.material ?? createAlpineRockMaterial();
    const farGeometries = this.farGeometries;
    while (this.meshes.length < this.lodBatches.count) {
      const batch = this.meshes.length;
      const kind = this.lodBatches.kind(batch);
      const far = this.lodBatches.isFarBatch(batch);
      let geometry;
      if (far && farGeometries.has(kind)) geometry = farGeometries.get(kind).clone();
      else {
        geometry = createAlpineRockGeometry(kind, far);
        if (far) farGeometries.set(kind, geometry);
      }
      geometry.setAttribute('instanceSnow', new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY), 1));
      const mesh = new THREE.InstancedMesh(geometry, material, CAPACITY);
      mesh.count = 0;
      mesh.frustumCulled = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.root.add(mesh);
      this.meshes.push(mesh);
      this.terrainView.drawPreparation?.register(mesh);
      this.snowCapMeshes.push(null);
      if (this.meshes.length < this.lodBatches.count && shouldYield()) return false;
    }
    return true;
  }

  ensureSnowCapMesh(batch) {
    if (this.snowCapMeshes[batch] || this.lodBatches.isFarBatch(batch)) return this.snowCapMeshes[batch];
    const sourceGeom = this.meshes[batch]?.geometry;
    if (!sourceGeom) return null;
    const capGeom = createRockSnowCapGeometry(sourceGeom, { groundY: SNOW_CAP_GROUND_Y });
    if (!capGeom) return null;
    capGeom.setAttribute('instanceSnow', new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY), 1));
    this.snowCapMaterial ??= createRockSnowCapMaterial({ snowSource: 'instanceSnow' });
    const capMesh = new THREE.InstancedMesh(capGeom, this.snowCapMaterial, CAPACITY);
    capMesh.name = `alpine-rock-snowcap-${batch}`;
    capMesh.count = 0;
    capMesh.visible = false;
    capMesh.frustumCulled = true;
    capMesh.castShadow = true;
    capMesh.receiveShadow = true;
    this.root.add(capMesh);
    this.snowCapMeshes[batch] = capMesh;
    this.terrainView.drawPreparation?.register(capMesh);
    return capMesh;
  }

  write(publicationBudget = null, shouldYield = undefined) {
    const rocks = this.residency.values().flat().filter(({ id }) => !minedRocks.has(id));
    if (rocks.length && !this.ensureMeshes(shouldYield)) return false;
    if (!admitInstancePublication(publicationBudget, this.lodBatches.count, CAPACITY, 17)) return false;
    this.anchor.follow(this.floatingOrigin.getState());
    this.lodBatches.plan(rocks, this.meshes, CAPACITY);
    const dirty = this.meshes.map(mesh => ({ matrix: new InstanceDirtySpan(mesh.instanceMatrix), snow: new InstanceDirtySpan(mesh.geometry.attributes.instanceSnow) }));
    for (const mesh of this.meshes) mesh.count = 0;
    for (const cap of this.snowCapMeshes) {
      if (cap) { cap.count = 0; cap.visible = false; }
    }
    const capDirty = new Array(this.meshes.length).fill(null);
    const kindCounts = new Uint32Array(ALPINE_ROCK_KINDS);
    for (const rock of rocks) {
      if (kindCounts[rock.kind] >= CAPACITY) continue;
      const batch = this.lodBatches.index(rock);
      const mesh = this.meshes[batch];
      if (mesh.count >= CAPACITY) continue;
      placeAlpineRock(scratch, rock, this.anchor);
      const range = dirty[batch];
      range.matrix.matrix(mesh.count, scratch.matrix);
      range.snow.scalar(mesh.count, rock.snow);
      mesh.count += 1;
      if (rock.snow >= SNOW_CAP_MIN && !this.lodBatches.isFarBatch(batch)) {
        const capMesh = this.ensureSnowCapMesh(batch);
        if (capMesh && capMesh.count < CAPACITY) {
          capDirty[batch] ??= {
            matrix: new InstanceDirtySpan(capMesh.instanceMatrix),
            snow: new InstanceDirtySpan(capMesh.geometry.attributes.instanceSnow),
          };
          capDirty[batch].matrix.matrix(capMesh.count, scratch.matrix);
          capDirty[batch].snow.scalar(capMesh.count, rock.snow);
          capMesh.count += 1;
          capMesh.visible = true;
        }
      }
      kindCounts[rock.kind]++;
    }
    for (const range of dirty) { range.matrix.publish(); range.snow.publish(); }
    for (const mesh of this.meshes) mesh.computeBoundingSphere();
    for (let batch = 0; batch < this.snowCapMeshes.length; batch += 1) {
      const cap = this.snowCapMeshes[batch];
      if (!cap) continue;
      if (capDirty[batch]) {
        capDirty[batch].matrix.publish();
        capDirty[batch].snow.publish();
        cap.computeBoundingSphere();
      }
    }
    return true;
  }

  /** @param {{ x: number, z: number }} cameraWorld canonical metres */
  update(cameraWorld, shouldYield = () => false, publicationBudget = null) {
    if (this.lodBatches.updateFocus(cameraWorld) && this.meshes.length) this.publicationPending = true;
    this.residency.refocus(cameraWorld.x, cameraWorld.z);
    if (this.residency.step(this.resolve, shouldYield)) this.publicationPending = true;
    if (this.publicationPending && !shouldYield() && this.write(publicationBudget, shouldYield)) this.publicationPending = false;
    this.anchor.place(this.root, this.floatingOrigin.getState());
  }

  dispose() {
    const drawPreparation = this.terrainView?.drawPreparation;
    this.releaseMined();
    this.root.removeFromParent();
    for (const mesh of this.meshes) {
      drawPreparation?.cancel?.(mesh);
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.meshes[0]?.material.dispose();
    for (const cap of this.snowCapMeshes) {
      if (!cap) continue;
      drawPreparation?.cancel?.(cap);
      cap.geometry.dispose();
      cap.dispose();
    }
    this.snowCapMeshes.length = 0;
    this.snowCapMaterial?.dispose();
    this.snowCapMaterial = null;
  }
}
