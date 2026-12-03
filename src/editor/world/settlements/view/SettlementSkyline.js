import * as THREE from 'three/webgpu';
import { abs, float, fract, mix, mx_noise_float, normalWorld, normalize, positionWorld, smoothstep, vec2, vertexColor } from 'three/tsl';
import { disposeRenderableObject } from '../../../../render/disposeRenderableObject.js';
import { stagedDrawPublication, WAIT_FOR_DRAW_PREPARATION } from '../../../../render/preparation/StagedDrawPublication.js';
import { PerfCounters } from '../../../performance/qa/PerfCounters.js';
import { buildingShadeEmission } from '../../../stylized/forest/foliageLight.js';

export const SETTLEMENT_SKYLINE = Object.freeze({ radius: 3200, near: 560, maxTowns: 8 });

/**
 * A town's massing stands in for it until the town itself is drawn: hidden once its
 * site is ready (`isDrawn`), or, without one, inside SETTLEMENT_SKYLINE.near. A
 * population-sized city is wider than `near`, so the site, not the distance, decides.
 */

/**
 * The massing's flat colour, painted like the rocks: broad tonal breakup, and on
 * walls the rhythm of windows and floors, on roofs the courses of tiles, with a
 * darker foot. From world position alone, so it costs no geometry. A box of one
 * colour read as a white block standing in the street while a city loaded.
 */
function paintedMassing(base) {
  const p = positionWorld;
  const n = normalize(normalWorld);
  const roof = smoothstep(0.25, 0.45, n.y);
  // Along the wall: world xz projected on the face's horizontal tangent.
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
  // Weathered toward the foot, as the real walls' damp band.
  const foot = smoothstep(0, 3, p.y.sub(p.y.div(40).floor().mul(40))).mul(0.1).add(0.9);
  return mix(wall.mul(foot), roofed, roof).mul(tone);
}

/** Worker-prepared massing; installation and shader preparation are deferred. */
export class SettlementSkyline {
  constructor({ scene, getDrawPreparation = () => null, isDrawn = null, isDistrictDrawn = null, districtEnabled = false }) {
    this.root = new THREE.Group(); this.root.name = 'settlement-skylines'; scene.add(this.root);
    this.isDrawn = isDrawn;
    this.isDistrictDrawn = isDistrictDrawn;
    this.districtEnabled = districtEnabled;
    this.getDrawPreparation = getDrawPreparation;
    this.material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.94, metalness: 0,
      side: THREE.DoubleSide, flatShading: true });
    const painted = paintedMassing(vertexColor().rgb);
    this.material.colorNode = painted;
    // Half the buildings' fill: at full fill a limewashed box glowed white beside the street.
    this.material.emissiveNode = buildingShadeEmission(painted, { fill: 1.1, bounce: 1.3, ambient: false });
    this.material.name = 'settlement-skyline';
    this.towns = new Map(); this.expected = new Map(); this.jobs = new Map(); this.failed = new Map();
    this.staged = new Map();
    this.origin = { x: 0, z: 0 }; this.focus = { x: 0, z: 0 };
  }

  refresh(field, focus, tileSize, getPlan = entry => entry.plan, pinnedIds = null) {
    const candidates = field ? field.entriesNear(focus.x / tileSize, -focus.z / tileSize,
      SETTLEMENT_SKYLINE.radius / tileSize) : [];
    const near = this.districtEnabled && pinnedIds
      ? [...candidates.filter(({ entry }) => pinnedIds.has(entry.settlement.id)),
        ...candidates.filter(({ entry }) => !pinnedIds.has(entry.settlement.id))].slice(0, SETTLEMENT_SKYLINE.maxTowns)
      : candidates.slice(0, SETTLEMENT_SKYLINE.maxTowns);
    this.expected = new Map(near.map(({ entry }) => [entry.settlement.id, entry]));
    for (const [id, town] of this.towns) if (!this.expected.has(id)) {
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

  disposeTown(town) {
    const drawPreparation = this.getDrawPreparation?.();
    if (town.districts?.length) {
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
        town = { id, mesh, centre, districts: [] };
        for (const range of arrays.districts) {
          const child = yield* this.createMesh(id, arrays, range);
          mesh.add(child);
          town.districts.push({ key: range.key, sphere: range.sphere, mesh: child });
        }
      } else {
        const mesh = yield* this.createMesh(id, arrays);
        town = { id, mesh, centre };
      }
      this.staged.set(id, town);
      this.place(town);
      yield* stagedDrawPublication(this.root, [town.mesh], this.getDrawPreparation());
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
        // Shader readiness changes between frames, not by spinning this job.
      }
      if (shouldYield()) return;
    }
  }

  place({ id, mesh, centre, districts }) {
    mesh.position.set(centre.x - this.origin.x, 0, centre.z - this.origin.z);
    const fallback = () => this.isDrawn ? !this.isDrawn(id)
      : Math.hypot(centre.x - this.focus.x, centre.z - this.focus.z) > SETTLEMENT_SKYLINE.near;
    if (districts?.length && this.isDistrictDrawn) {
      mesh.visible = true;
      for (const district of districts) district.mesh.visible = !this.isDistrictDrawn(id, district.key);
    } else mesh.visible = fallback();
  }
  update(focus, origin) {
    Object.assign(this.origin, origin); Object.assign(this.focus, focus);
    for (const town of this.towns.values()) this.place(town);
    for (const town of this.staged.values()) this.place(town);
  }
  get pending() { return this.expected.size - this.towns.size; }
  getPreparationStatus() {
    let districts = 0, visibleDistricts = 0;
    for (const town of this.towns.values()) for (const district of town.districts ?? []) {
      districts += 1;
      visibleDistricts += Number(town.mesh.visible && district.mesh.visible);
    }
    return { districts, visibleDistricts, ready: this.pending === 0 && this.failed.size === 0, expected: this.expected.size,
      installed: this.towns.size, pending: this.pending, failed: this.failed.size,
      errors: [...this.failed.values()].map(error => error.message) };
  }
  clear() {
    for (const job of this.jobs.values()) job.return(); this.jobs.clear();
    for (const town of this.towns.values()) {
      this.disposeTown(town);
      PerfCounters.inc('settlementSkylinesDisposed');
    }
    this.towns.clear(); this.expected.clear(); this.failed.clear();
  }
  dispose() { this.clear(); this.material.dispose(); this.root.removeFromParent(); }
}
