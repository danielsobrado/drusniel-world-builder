import { bakeProxyVertices, proxyMaterial } from '../../../stylized/hlod/BakedProxyMaterial.js';
import * as THREE from 'three/webgpu';
import { abs, float, fract, mix, mx_noise_float, normalWorld, normalize, positionWorld, smoothstep, vec2, vertexColor } from 'three/tsl';
import { disposeRenderableObject } from '../../../../render/disposeRenderableObject.js';
import { stagedDrawPublication, WAIT_FOR_DRAW_PREPARATION } from '../../../../render/preparation/StagedDrawPublication.js';
import { PerfCounters } from '../../../performance/qa/PerfCounters.js';
import { buildingShadeEmission } from '../../../stylized/forest/foliageLight.js';

export const SETTLEMENT_SKYLINE = Object.freeze({ radius: 3200, near: 560, maxTowns: 8 });

const WORLD_AABB_SCRATCH = { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };

function translateAabb(localAabb, centre, out = WORLD_AABB_SCRATCH) {
  out.minX = centre.x + localAabb.minX;
  out.maxX = centre.x + localAabb.maxX;
  out.minY = localAabb.minY;
  out.maxY = localAabb.maxY;
  out.minZ = centre.z + localAabb.minZ;
  out.maxZ = centre.z + localAabb.maxZ;
  return out;
}

/**
 * The massing's flat colour, painted like the rocks: broad tonal breakup, and on
 * walls the rhythm of windows and floors, on roofs the courses of tiles, with a
 * darker foot. From world position alone, so it costs no geometry.
 */
function paintedMassing(base) {
  const p = positionWorld;
  const n = normalize(normalWorld);
  const roof = smoothstep(0.25, 0.45, n.y);
  const tangent = normalize(vec2(n.z, n.x.negate()).add(vec2(1e-4, 0)));
  const along = p.x.mul(tangent.x).add(p.z.mul(tangent.y));
  const bay = fract(along.div(2.6)), floor = fract(p.y.div(3.1));
  const window = smoothstep(0.32, 0.36, bay).mul(float(1).sub(smoothstep(0.64, 0.68, bay)))
    .mul(smoothstep(0.38, 0.42, floor)).mul(float(1).sub(smoothstep(0.74, 0.78, floor)));
  const band = float(1).sub(smoothstep(0.0, 0.02, abs(floor.sub(0.06)))).mul(0.12);
  const wall = base.mul(float(1).sub(window.mul(0.55)).sub(band));
  const course = smoothstep(0.55, 0.95, fract(p.y.mul(2.8))).mul(0.14);
  const roofed = base.mul(float(1).sub(course));
  const tone = mx_noise_float(p.mul(0.07)).mul(0.2).add(mx_noise_float(p.mul(0.6)).mul(0.08)).add(0.9);
  const foot = smoothstep(0, 3, p.y.sub(p.y.div(40).floor().mul(40))).mul(0.1).add(0.9);
  return mix(wall.mul(foot), roofed, roof).mul(tone);
}

/** Worker-prepared massing; installation and shader preparation are deferred. */
export class SettlementSkyline {
  constructor({
    scene,
    getDrawPreparation = () => null,
    isDrawn = null,
    isDistrictDrawn = null,
    districtEnabled = false,
    bakedMaterials = false,
    hlodCoordinator = null,
    horizonCuller = null,
    maxRadiusMeters = SETTLEMENT_SKYLINE.radius,
    maxTowns = SETTLEMENT_SKYLINE.maxTowns,
  }) {
    this.root = new THREE.Group(); this.root.name = 'settlement-skylines'; scene.add(this.root);
    this.isDrawn = isDrawn;
    this.isDistrictDrawn = isDistrictDrawn;
    this.districtEnabled = districtEnabled;
    this.getDrawPreparation = getDrawPreparation;
    this.hlodCoordinator = hlodCoordinator;
    this.horizonCuller = horizonCuller;
    this.maxRadiusMeters = maxRadiusMeters;
    this.maxTowns = maxTowns;
    this.bakedMaterials = bakedMaterials;
    if (this.bakedMaterials) this.material = proxyMaterial(true);
    else {
      this.material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.94, metalness: 0,
        side: THREE.DoubleSide, flatShading: true });
      const painted = paintedMassing(vertexColor().rgb);
      this.material.colorNode = painted;
      this.material.emissiveNode = buildingShadeEmission(painted, { fill: 1.1, bounce: 1.3, ambient: false });
      this.material.name = 'settlement-skyline';
    }
    this.towns = new Map(); this.expected = new Map(); this.jobs = new Map(); this.failed = new Map();
    this.staged = new Map();
    this.origin = { x: 0, z: 0 }; this.focus = { x: 0, y: 0, z: 0 };
  }

  refresh(field, focus, tileSize, getPlan = entry => entry.plan, pinnedIds = null) {
    const candidates = field ? field.entriesNear(focus.x / tileSize, -focus.z / tileSize,
      this.maxRadiusMeters / tileSize) : [];
    const near = this.districtEnabled && pinnedIds
      ? [...candidates.filter(({ entry }) => pinnedIds.has(entry.settlement.id)),
        ...candidates.filter(({ entry }) => !pinnedIds.has(entry.settlement.id))].slice(0, this.maxTowns)
      : candidates.slice(0, this.maxTowns);
    this.expected = new Map(near.map(({ entry }) => [entry.settlement.id, entry]));
    for (const [id, town] of this.towns) if (!this.expected.has(id)) {
      this.unregisterCoordinatorNodes(town);
      this.disposeTown(town);
      PerfCounters.inc('settlementSkylinesDisposed');
      this.towns.delete(id);
    }
    for (const [id, job] of this.jobs) if (!this.expected.has(id)) {
      job.return(); this.jobs.delete(id);
    }
    for (const id of this.failed.keys()) if (!this.expected.has(id)) this.failed.delete(id);
    for (const { entry } of near) {
      const id = entry.settlement.id;
      getPlan(entry);
      if (this.towns.has(id) || this.jobs.has(id) || this.failed.has(id)) continue;
      if (!entry.skyline) continue;
      const centre = { x: entry.settlement.cellX * tileSize, z: -entry.settlement.cellZ * tileSize };
      this.jobs.set(id, this.install(id, entry.skyline, centre));
    }
  }

  registerCoordinatorNodes(town) {
    if (!this.hlodCoordinator) return;
    if (town.districts?.length) {
      const districtNodeIds = [];
      for (const d of town.districts) {
        const nodeId = `settlement:${town.id}:district:${d.key}`;
        const childDetailId = `settlement:${town.id}:detail:${d.key}`;
        districtNodeIds.push(nodeId);
        this.hlodCoordinator.registerProxyNode(nodeId, {
          children: [childDetailId],
          domain: 'settlements',
          proxyReady: true,
          wantedByLod: true,
        });
      }
      this.hlodCoordinator.registerProxyNode(`settlement:${town.id}:skyline`, {
        children: districtNodeIds,
        domain: 'settlements',
        proxyReady: true,
        wantedByLod: false,
      });
    } else {
      this.hlodCoordinator.registerProxyNode(`settlement:${town.id}:skyline`, {
        children: [`settlement:${town.id}:site`],
        domain: 'settlements',
        proxyReady: true,
        wantedByLod: true,
      });
    }
  }

  unregisterCoordinatorNodes(town) {
    if (!this.hlodCoordinator || !town) return;
    this.hlodCoordinator.unregisterProxyNode(`settlement:${town.id}:skyline`);
    for (const d of town.districts ?? []) {
      this.hlodCoordinator.unregisterProxyNode(`settlement:${town.id}:district:${d.key}`);
    }
  }

  disposeTown(town) {
    const drawPreparation = this.getDrawPreparation?.();
    if (town.districts?.length) {
      if (town.wholeMesh) disposeRenderableObject(town.wholeMesh, { drawPreparation });
      for (const district of town.districts) disposeRenderableObject(district.mesh, { drawPreparation });
      town.mesh.removeFromParent();
    } else disposeRenderableObject(town.mesh, { drawPreparation });
  }

  *createMesh(id, arrays, range = null) {
    const geometry = new THREE.BufferGeometry();
    let complete = false;
    try {
      for (const [name, array] of [['position', arrays.positions], ['color', arrays.colors], ['normal', arrays.normals]]) {
        yield;
        const values = range ? array.subarray(range.vertexStart * 3, (range.vertexStart + range.vertexCount) * 3) : array;
        geometry.setAttribute(name, new THREE.BufferAttribute(values, 3));
      }
      yield;
      let indices = arrays.indices;
      if (range) {
        const Type = range.vertexCount <= 65536 ? Uint16Array : Uint32Array;
        indices = new Type(range.indexCount);
        for (let i = 0; i < indices.length; i += 1) {
          const index = arrays.indices[range.indexStart + i] - range.vertexStart;
          if (index < 0 || index >= range.vertexCount) throw new Error(`Invalid skyline district index: ${range.key}`);
          indices[i] = index;
          if (i % 4096 === 4095) yield;
        }
      }
      geometry.setIndex(new THREE.BufferAttribute(indices, 1));
      if (this.bakedMaterials) yield* bakeProxyVertices(geometry, true);
      const sphere = range?.sphere ?? arrays.sphere;
      geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3().fromArray(sphere.center), sphere.radius);
      yield;
      const mesh = new THREE.Mesh(geometry, this.material);
      mesh.name = `settlement-skyline-${id}${range ? ':' + range.key : ''}`;
      mesh.castShadow = false; mesh.receiveShadow = false; mesh.userData.skipWarmup = true;
      complete = true;
      return mesh;
    } finally {
      if (!complete) geometry.dispose();
    }
  }

  *install(id, arrays, centre) {
    let town = null, published = false;
    try {
      if (this.districtEnabled && arrays.districts?.length) {
        const mesh = new THREE.Group();
        mesh.name = `settlement-skyline-${id}`;
        // Single-draw whole-town mesh shares the existing typed arrays (zero extra CPU array copies!)
        // so distant 69-district cities render in 1 WebGPU draw call instead of 69.
        const wholeMesh = yield* this.createMesh(id, arrays);
        wholeMesh.name = `settlement-skyline-${id}:whole`;
        mesh.add(wholeMesh);
        town = {
          id,
          mesh,
          wholeMesh,
          centre,
          sphere: arrays.sphere,
          aabb: arrays.aabb ?? null,
          geometricError: arrays.geometricError ?? 2.2,
          districts: [],
        };
        for (const range of arrays.districts) {
          const child = yield* this.createMesh(id, arrays, range);
          mesh.add(child);
          town.districts.push({
            key: range.key,
            sphere: range.sphere,
            aabb: range.aabb ?? null,
            geometricError: range.geometricError ?? arrays.geometricError ?? 2.2,
            mesh: child,
            renderVisible: true,
          });
        }
      } else {
        const mesh = yield* this.createMesh(id, arrays);
        town = {
          id,
          mesh,
          centre,
          sphere: arrays.sphere,
          aabb: arrays.aabb ?? null,
          geometricError: arrays.geometricError ?? 2.2,
        };
      }
      this.staged.set(id, town);
      this.place(town);
      yield* stagedDrawPublication(this.root, [town.mesh], this.getDrawPreparation());
      this.registerCoordinatorNodes(town);
      this.place(town); this.root.add(town.mesh); this.towns.set(id, town); published = true;
      PerfCounters.inc('settlementSkylinesInstalled');
    } finally {
      this.staged.delete(id);
      if (!published && town) this.disposeTown(town);
    }
  }

  advance(shouldYield) {
    for (const [id, job] of this.jobs) {
      while (!shouldYield()) {
        try {
          const step = job.next();
          if (step.done) { this.jobs.delete(id); break; }
          if (step.value === WAIT_FOR_DRAW_PREPARATION) return;
        } catch (error) { this.failed.set(id, error); this.jobs.delete(id); break; }
      }
      if (shouldYield()) return;
    }
  }

  #isAabbOccluded(key, localAabb, centre) {
    if (!this.horizonCuller || !localAabb) return false;
    return this.horizonCuller.isBoxOccluded(
      key,
      translateAabb(localAabb, centre),
      this.focus,
    );
  }

  place(town) {
    const { id, mesh, wholeMesh, centre, districts, aabb } = town;
    mesh.position.set(centre.x - this.origin.x, 0, centre.z - this.origin.z);
    const fallback = () => this.isDrawn ? !this.isDrawn(id)
      : Math.hypot(centre.x - this.focus.x, centre.z - this.focus.z) > SETTLEMENT_SKYLINE.near;

    const townOccluded = aabb ? this.#isAabbOccluded(`skyline:${id}`, aabb, centre) : false;

    if (districts?.length && this.isDistrictDrawn) {
      let renderVisibleCount = 0;
      for (const district of districts) {
        const detailDrawn = Boolean(this.isDistrictDrawn(id, district.key));
        const distOccluded = !detailDrawn && (
          townOccluded
          || (district.aabb ? this.#isAabbOccluded(`skyline:${id}:${district.key}`, district.aabb, centre) : false)
        );
        district.renderVisible = !detailDrawn && !distOccluded;
        if (district.renderVisible) renderVisibleCount += 1;

        if (this.hlodCoordinator && this.towns.has(id)) {
          const nodeId = `settlement:${id}:district:${district.key}`;
          const childId = `settlement:${id}:detail:${district.key}`;
          this.hlodCoordinator.setProxyWanted(nodeId, !detailDrawn);
          this.hlodCoordinator.setProxyOccluded(nodeId, distOccluded);
          if (detailDrawn) this.hlodCoordinator.onChildGpuReady(childId);
          else this.hlodCoordinator.onChildEvicting(childId);
        }
      }

      if (renderVisibleCount === 0) {
        mesh.visible = false;
        if (wholeMesh) wholeMesh.visible = false;
        for (const district of districts) district.mesh.visible = false;
      } else if (renderVisibleCount === districts.length && wholeMesh) {
        // Fast single-draw path: entire town is un-occluded proxy -> 1 draw call instead of N districts!
        mesh.visible = true;
        wholeMesh.visible = true;
        for (const district of districts) district.mesh.visible = false;
      } else {
        mesh.visible = true;
        if (wholeMesh) wholeMesh.visible = false;
        for (const district of districts) district.mesh.visible = district.renderVisible;
      }
      if (this.hlodCoordinator && this.towns.has(id)) {
        this.hlodCoordinator.setProxyOccluded(`settlement:${id}:skyline`, townOccluded);
      }
      return;
    }

    const proxyWanted = fallback();
    mesh.visible = proxyWanted && !townOccluded;
    if (this.hlodCoordinator && this.towns.has(id)) {
      const nodeId = `settlement:${id}:skyline`;
      const childId = `settlement:${id}:site`;
      this.hlodCoordinator.setProxyWanted(nodeId, proxyWanted);
      this.hlodCoordinator.setProxyOccluded(nodeId, townOccluded);
      if (!proxyWanted) this.hlodCoordinator.onChildGpuReady(childId);
      else this.hlodCoordinator.onChildEvicting(childId);
    }
  }

  update(focus, origin, cameraY = null) {
    Object.assign(this.origin, origin);
    this.focus.x = focus.x;
    this.focus.z = focus.z;
    if (Number.isFinite(cameraY)) this.focus.y = cameraY;
    else if (Number.isFinite(focus.y)) this.focus.y = focus.y;
    let batchedTowns = 0;
    for (const town of this.towns.values()) {
      this.place(town);
      if (town.mesh.visible && town.wholeMesh?.visible) batchedTowns += 1;
    }
    for (const town of this.staged.values()) this.place(town);
    PerfCounters.set('settlementSkylineBatchedTowns', batchedTowns);
  }

  get pending() { return this.expected.size - this.towns.size; }
  getPreparationStatus() {
    let districts = 0, visibleDistricts = 0;
    for (const town of this.towns.values()) for (const district of town.districts ?? []) {
      districts += 1;
      visibleDistricts += Number(town.mesh.visible && (district.renderVisible ?? district.mesh.visible));
    }
    return { districts, visibleDistricts, ready: this.pending === 0 && this.failed.size === 0, expected: this.expected.size,
      installed: this.towns.size, pending: this.pending, failed: this.failed.size,
      errors: [...this.failed.values()].map(error => error.message) };
  }
  clear() {
    for (const job of this.jobs.values()) job.return(); this.jobs.clear();
    for (const town of this.towns.values()) {
      this.unregisterCoordinatorNodes(town);
      this.disposeTown(town);
      PerfCounters.inc('settlementSkylinesDisposed');
    }
    this.towns.clear(); this.expected.clear(); this.failed.clear();
  }
  dispose() { this.clear(); this.material.dispose(); this.root.removeFromParent(); }
}
