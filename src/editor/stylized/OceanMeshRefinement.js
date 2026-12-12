import * as THREE from 'three/webgpu';
import { oceanMeshCapacity, selectOceanRefinement } from '../water/OceanMeshPolicy.js';
import { buildRefinedOceanMesh } from '../water/OceanMeshTopology.js';
import { resolveOffshoreFft } from '../water/fft/OceanFftConfig.js';
import { seaStateUniforms } from '../water/seaState.js';
import { PerfCounters } from '../performance/qa/PerfCounters.js';

export function createRefinedOceanGeometry(segments, worldSize) {
  const mesh = buildRefinedOceanMesh(segments, worldSize);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(mesh.uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
  geometry.name = 'ocean-interior-refined';
  return geometry;
}

/** One shared refined geometry; no terrain rebuild, no per-slot GPU buffers. */
export class OceanMeshRefinement {
  static create(terrainView, water) {
    if (!water?.enabled || !water.sea?.enabled) return null;
    const fft = resolveOffshoreFft(water.sea.offshoreFft);
    const capacity = oceanMeshCapacity(fft.mesh, water.qualityTier);
    if (!fft.enabled || !fft.geometry.enabled || !capacity || terrainView.chunkSize > 128) return null;
    return new OceanMeshRefinement(terrainView, fft.mesh, fft.blend, capacity);
  }

  constructor(terrainView, settings, blend, capacity) {
    this.terrainView = terrainView;
    this.settings = settings;
    this.blend = blend;
    this.capacity = capacity;
    this.source = null;
    this.nextUpdate = -Infinity;
    this.lastTimestamp = -Infinity;
    this.active = new Set();
  }

  update(timestamp, camera, slots, shouldYield = null) {
    if (!Number.isFinite(timestamp)) return;
    if (timestamp < this.lastTimestamp) this.nextUpdate = -Infinity;
    this.lastTimestamp = timestamp;
    // A recycled or hidden slot releases its admission even between policy ticks.
    for (const slot of this.active) {
      if (!slot.oceanRefinementEligible || !slot.mesh.visible || !slot.oceanRefined) {
        slot.setOceanRefinement(null);
        this.active.delete(slot);
      }
    }
    const altitude = camera?.position.y - seaStateUniforms.seaLevel.value;
    if (!camera || !Number.isFinite(altitude) || altitude > this.settings.cameraHeightLimitMeters || altitude < -2) {
      for (const slot of this.active) slot.setOceanRefinement(null);
      this.active.clear();
      this.publishCounters();
      return;
    }
    if (timestamp < this.nextUpdate) { this.publishCounters(); return; }
    this.nextUpdate = timestamp + 1000 / this.settings.updateHz;
    const half = this.terrainView.chunkWorldSize / 2;
    const candidates = [];
    for (let id = 0; id < slots.length; id++) {
      const slot = slots[id];
      if (!slot.oceanRefinementEligible || !slot.mesh.visible) continue;
      const position = slot.mesh.position;
      const dx = Math.max(0, Math.abs(camera.position.x - position.x) - half);
      const dz = Math.max(0, Math.abs(camera.position.z - position.z) - half);
      candidates.push({ id, eligible: true, refined: slot.oceanRefined, distance: Math.hypot(dx, dz) });
    }
    const selected = selectOceanRefinement(candidates, this.settings, this.capacity).map(id => slots[id]);
    const wanted = new Set(selected);
    for (const slot of this.active) if (!wanted.has(slot)) {
      slot.setOceanRefinement(null);
      this.active.delete(slot);
    }
    let promoted = 0;
    for (const slot of selected) {
      if (this.active.has(slot)) continue;
      if (promoted >= this.settings.maxPromotionsPerStep || shouldYield?.()) break;
      this.source ??= createRefinedOceanGeometry(this.terrainView.chunkSize, this.terrainView.chunkWorldSize);
      slot.setOceanRefinement(this.source);
      this.active.add(slot);
      promoted++;
    }
    PerfCounters.inc('oceanMeshPromotions', promoted);
    this.publishCounters();
  }

  publishCounters() {
    PerfCounters.set('oceanMeshRefinedChunks', this.active.size);
    PerfCounters.set('oceanMeshExtraTriangles', this.active.size * Math.max(0, (this.source?.index.count ?? 0) / 3
      - this.terrainView.chunkSize ** 2 * 2));
  }

  dispose() {
    for (const slot of this.active) slot.setOceanRefinement(null);
    this.active.clear();
    this.source?.dispose();
    this.source = null;
    this.publishCounters();
  }
}
