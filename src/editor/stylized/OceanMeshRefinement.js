import * as THREE from 'three/webgpu';
import { oceanMeshCapacity, selectOceanRefinement } from '../water/OceanMeshPolicy.js';
import { buildRefinedOceanMesh } from '../water/OceanMeshTopology.js';
import { advanceOceanMorph, oceanMorphWeight } from '../water/OceanMeshMorph.js';
import { resolveOffshoreFft } from '../water/fft/OceanFftConfig.js';
import { OCEAN_FFT_STATE } from '../water/fft/OceanFftRuntime.js';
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
    this.progress = new Map();
    this.wanted = [];
    this.preparing = null;
  }

  canRefine() {
    const preparation = this.terrainView.drawPreparation;
    if (!preparation?.geometryStatus || preparation.disposed || !preparation.settings.enabled) return false;
    const fft = this.terrainView.stylizedSurface?.oceanFft;
    if (!fft?.binding.geometryFields) return true;
    const state = fft.runtime.state;
    return state === OCEAN_FFT_STATE.READY || state === OCEAN_FFT_STATE.ACTIVE || state === OCEAN_FFT_STATE.SUSPENDED;
  }

  update(timestamp, camera, slots, shouldYield = null) {
    if (!Number.isFinite(timestamp)) return;
    const elapsed = Number.isFinite(this.lastTimestamp) ? (timestamp - this.lastTimestamp) / 1000 : 0;
    if (elapsed < 0) this.nextUpdate = -Infinity;
    this.lastTimestamp = timestamp;
    // Hidden or recycled slots cannot retain the previous page's geometry.
    for (const slot of this.active) {
      if (!slot.oceanRefinementEligible || !slot.mesh.visible || !slot.oceanRefined) this.release(slot);
    }
    const altitude = camera?.position.y - seaStateUniforms.seaLevel.value;
    const admissible = this.canRefine() && camera && Number.isFinite(altitude)
      && altitude <= this.settings.cameraHeightLimitMeters && altitude >= -2;
    const policyDue = timestamp >= this.nextUpdate;
    if (!admissible) {
      this.wanted = [];
      this.nextUpdate = -Infinity;
    } else if (policyDue) {
      this.nextUpdate = timestamp + 1000 / this.settings.updateHz;
      const half = this.terrainView.chunkWorldSize / 2;
      const candidates = [];
      for (let id = 0; id < slots.length; id++) {
        const slot = slots[id];
        if (!slot.oceanRefinementEligible || !slot.mesh.visible || this.preparationFailed(slot)) continue;
        const position = slot.mesh.position;
        const dx = Math.max(0, Math.abs(camera.position.x - position.x) - half);
        const dz = Math.max(0, Math.abs(camera.position.z - position.z) - half);
        candidates.push({ id, eligible: true, refined: this.active.has(slot), distance: Math.hypot(dx, dz) });
      }
      this.wanted = selectOceanRefinement(candidates, this.settings, this.capacity)
        .map(id => ({ slot: slots[id], descriptor: slots[id].terrainSlot.descriptor }));
    }
    const selected = this.wanted.filter(({ slot, descriptor }) => slot.terrainSlot.descriptor === descriptor
      && slot.oceanRefinementEligible && slot.mesh.visible).map(({ slot }) => slot);
    if (this.preparing && (!selected.includes(this.preparing.slot)
      || this.preparing.descriptor !== this.preparing.slot.terrainSlot.descriptor)) this.cancelPreparation();
    const wanted = new Set(selected);
    for (const slot of this.active) {
      const progress = advanceOceanMorph(this.progress.get(slot), wanted.has(slot), elapsed, this.settings.morphSeconds);
      this.progress.set(slot, progress);
      slot.oceanRefinementWeight.value = oceanMorphWeight(progress);
      if (progress === 0 && !wanted.has(slot)) this.release(slot);
    }
    let promoted = 0;
    if (admissible && policyDue) for (const slot of selected) {
      if (this.active.has(slot)) continue;
      if (this.active.size >= this.capacity || promoted >= this.settings.maxPromotionsPerStep || shouldYield?.()) break;
      this.source ??= createRefinedOceanGeometry(this.terrainView.chunkSize, this.terrainView.chunkWorldSize);
      if (!this.prepareSlot(slot)) {
        if (this.preparationFailed(slot)) { this.cancelPreparation(); continue; }
        break;
      }
      this.preparing = null;
      slot.setOceanRefinement(this.source, 0);
      this.active.add(slot);
      this.progress.set(slot, 0);
      promoted++;
    }
    PerfCounters.inc('oceanMeshPromotions', promoted);
    this.publishCounters();
  }

  prepareSlot(slot) {
    if (!this.canRefine()) return false;
    const preparation = this.terrainView.drawPreparation;
    if (this.preparing && this.preparing.slot !== slot) this.cancelPreparation();
    this.preparing = { slot, descriptor: slot.terrainSlot.descriptor };
    const geometry = slot.prepareOceanRefinement(this.source);
    // Warm both topologies before publishing either refraction variant.
    for (const material of [slot.material, slot.ensureRefractiveMaterial()]) {
      if (preparation.isMaterialReady(slot.mesh, material) && !preparation.isMaterialPrepared(slot.mesh, material)) return false;
      if (!preparation.isMaterialReady(slot.mesh, material)) {
        preparation.requestMaterial(slot.mesh, material);
        return false;
      }
      const status = preparation.geometryStatus(slot.mesh, material, geometry);
      if (status === 'ready') continue;
      if (status === 'idle' && preparation.requestGeometry(slot.mesh, material, geometry)) PerfCounters.inc('oceanMeshWarmupRequests');
      PerfCounters.inc('oceanMeshWarmupDeferred');
      return false;
    }
    // Do not morph into a missing short-wave field: demand it while still coarse.
    const binding = this.terrainView.stylizedSurface?.oceanFft?.binding;
    if (binding?.geometryFields && binding.geometryAvailable.value !== 1) return false;
    PerfCounters.inc('oceanMeshWarmupReady');
    return true;
  }

  preparationFailed(slot) {
    const preparation = this.terrainView.drawPreparation;
    if (!preparation?.geometryStatus || !slot.refinedGeometry) return false;
    return [slot.material, slot.refractiveMaterial].some(material => material && (
      preparation.geometryStatus(slot.mesh, material, slot.refinedGeometry) === 'failed'
      || (preparation.isMaterialReady(slot.mesh, material) && !preparation.isMaterialPrepared(slot.mesh, material))));
  }

  cancelPreparation() {
    if (!this.preparing) return;
    this.terrainView.drawPreparation?.cancelGeometry?.(this.preparing.slot.mesh);
    this.preparing = null;
  }

  release(slot) {
    slot.setOceanRefinement(null);
    this.active.delete(slot);
    this.progress.delete(slot);
  }

  publishCounters() {
    let morphing = 0;
    for (const value of this.progress.values()) if (value > 0 && value < 1) morphing++;
    PerfCounters.set('oceanMeshMorphingChunks', morphing);
    PerfCounters.set('oceanMeshRefinedChunks', this.active.size);
    PerfCounters.set('oceanMeshExtraTriangles', this.active.size * Math.max(0, (this.source?.index.count ?? 0) / 3
      - this.terrainView.chunkSize ** 2 * 2));
  }

  dispose() {
    this.cancelPreparation();
    for (const slot of this.active) this.release(slot);
    this.wanted = [];
    this.source?.dispose();
    this.source = null;
    this.publishCounters();
  }
}
