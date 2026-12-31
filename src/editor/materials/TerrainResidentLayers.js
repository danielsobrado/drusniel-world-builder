import { TerrainArrayTexture } from './TerrainArrayTexture.js';
import { PerfCounters } from '../performance/qa/PerfCounters.js';
import { frame } from '../../config/FrameArchitecture.js';

/** A resident slot owns the same layer for its entire lifetime. */
export class TerrainResidentLayers {
  constructor(renderer, slots) {
    this.renderer = renderer;
    this.slots = slots;
    this.versions = new WeakMap();
  }

  publish(slot) {
    const { renderer, slots } = this;
    const device = renderer?.backend?.device;
    if (this.failed || !device || !renderer.backend.isWebGPUBackend || !renderer._textures?.has ||
        !renderer.initTexture || !slots.length || slots.length > device.limits.maxTextureArrayLayers ||
        slots[slot.slotIndex] !== slot) return null;
    try {
      if (this.device && this.device !== device) throw new Error('Terrain device changed');
      const { tileTexture, heightTexture, slotIndex } = slot;
      if (!this.tiles) {
        const bytes = (tileTexture.image.data.byteLength + heightTexture.image.data.byteLength) * slots.length;
        if (bytes > frame.draw.terrainArrayMiB * 1024 * 1024) return null;
        this.device = device;
        this.tiles = new TerrainArrayTexture(tileTexture, slots.length);
        this.heights = new TerrainArrayTexture(heightTexture, slots.length);
      }
      const previous = this.versions.get(slot);
      if (previous?.tile !== tileTexture.version || previous?.height !== heightTexture.version) {
        this.tiles.writeLayer(slotIndex, tileTexture.image.data);
        this.heights.writeLayer(slotIndex, heightTexture.image.data);
        this.versions.set(slot, { tile: tileTexture.version, height: heightTexture.version });
      } else if (renderer._textures.has(this.tiles.texture) && renderer._textures.has(this.heights.texture)) {
        return this;
      }
      const tiles = this.tiles.flush(renderer);
      const heights = this.heights.flush(renderer);
      if (!tiles.ready || !heights.ready) return null;
      PerfCounters.inc('terrainArrayUploadBytes', tiles.bytes + heights.bytes);
      PerfCounters.inc('terrainArrayLayerWrites', tiles.layers + heights.layers);
      return this;
    } catch (error) {
      this.failed = true;
      PerfCounters.inc('terrainArrayFallbacks');
      console.error('Restoring per-slot terrain bindings', error);
      return null;
    }
  }

  dispose() {
    this.tiles?.dispose();
    this.heights?.dispose();
  }
}
