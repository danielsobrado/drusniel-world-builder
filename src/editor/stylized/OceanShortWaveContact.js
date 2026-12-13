import { OceanGeometryContactSampler } from '../water/fft/OceanGeometryContactSampler.js';
import { sampleRefinedOceanHeight, sampleOceanContactExposure } from '../water/OceanMeshContact.js';
import { oceanGeometryEdgeWeight } from '../water/OceanMeshPolicy.js';
import { waterResidentHalfExtent, waterRimFlattenAmount } from './WaterHorizonRim.js';

const MAX_VERTEX_CACHE = 128;

/** Last submitted main-view short-wave surface, in canonical coordinates.
 * Only current, fully wet, nonfrozen refined slots can contribute to contact.
 */
export class OceanShortWaveContact {
  constructor(terrainView, settings) {
    this.terrainView = terrainView;
    this.settings = settings;
    this.sampler = new OceanGeometryContactSampler();
    this.pages = [];
    this.runtime = null;
  }

  capture(controller, active, camera) {
    const snapshot = controller?.runtime.geometrySnapshot;
    if (!snapshot || controller.binding.geometryAvailable.value !== 1 || !active?.size || !camera) {
      this.clear();
      return;
    }
    this.runtime = controller.runtime;
    this.sampler.update(snapshot);
    this.pages = [];
    const halfExtent = waterResidentHalfExtent.value;
    for (const slot of active) {
      const descriptor = slot.seaPhaseDescriptor;
      if (!descriptor || !slot.mesh.visible || !slot.oceanRefined || !slot.oceanRefinementEligible
        || slot.oceanRefinementWeight.value <= 0
        || slot.uploadedPage !== slot.terrainSlot.page || descriptor !== slot.terrainSlot.descriptor) continue;
      this.pages.push({ slot, descriptor, page: slot.uploadedPage, revision: slot.uploadedFieldRevision,
        weight: slot.oceanRefinementWeight.value, halfExtent, cache: new Map(),
        cameraX: camera.position.x - slot.mesh.position.x, cameraZ: camera.position.z - slot.mesh.position.z });
    }
  }

  sample(x, z) {
    if (!this.runtime?.output?.geometry || this.runtime.geometrySnapshot !== this.sampler.snapshot) return 0;
    const { chunkWorldSize: size, chunkSize: segments } = this.terrainView;
    for (const entry of this.pages) {
      const { slot, descriptor, page, revision } = entry;
      if (!slot.mesh.visible || !slot.oceanRefined || !slot.oceanRefinementEligible
        || slot.terrainSlot.descriptor !== descriptor || slot.uploadedPage !== page
        || slot.terrainSlot.page !== page || slot.uploadedFieldRevision !== revision
        || (page.waterFieldRevision ?? 0) !== revision) continue;
      const u = (x - descriptor.centerWorldX) / size + 0.5;
      const v = 0.5 - (z - descriptor.centerWorldZ) / size;
      if (u < 0 || u > 1 || v < 0 || v > 1) continue;
      return sampleRefinedOceanHeight(u, v, segments, (a, b) => this.vertexHeight(entry, a, b, size, segments), entry.weight);
    }
    return 0;
  }

  vertexHeight(entry, u, v, size, segments) {
    const key = `${u}:${v}`;
    if (entry.cache.has(key)) return entry.cache.get(key);
    const edge = oceanGeometryEdgeWeight(u, v, segments);
    if (edge === 0) return 0;
    const dx = (u - 0.5) * size, dz = (0.5 - v) * size;
    const rim = 1 - waterRimFlattenAmount(Math.hypot(dx - entry.cameraX, dz - entry.cameraZ), entry.halfExtent);
    const exposure = sampleOceanContactExposure(entry.slot.waterAppearancePixels, segments, u, v);
    if (rim <= 0 || exposure <= 0 || entry.weight <= 0) return 0;
    const limit = this.settings.shortWaveMaxHeightMeters;
    const height = this.sampler.sample(entry.descriptor.centerWorldX + dx, entry.descriptor.centerWorldZ + dz);
    const result = Math.max(-limit, Math.min(limit, height)) * edge * rim * exposure * entry.weight;
    if (entry.cache.size >= MAX_VERTEX_CACHE) entry.cache.delete(entry.cache.keys().next().value);
    entry.cache.set(key, result);
    return result;
  }

  clear() {
    this.pages = [];
    this.runtime = null;
    this.sampler.clear();
  }
}
