import { DataArrayTexture } from 'three/webgpu';

/** Experimental layer storage. The existing per-slot renderer does not use this yet. */
export class TerrainArrayTexture {
  constructor(template, layers) {
    const { data, width, height } = template?.image ?? {};
    if (!template?.isDataTexture || !ArrayBuffer.isView(data) || data instanceof DataView
        || !Number.isSafeInteger(width) || width <= 0 || !Number.isSafeInteger(height) || height <= 0
        || !Number.isSafeInteger(layers) || layers <= 0 || template.generateMipmaps || template.mipmaps?.length) {
      throw new Error('Terrain texture array requires a non-mipmapped typed DataTexture and a fixed layer count.');
    }
    const elements = data.length * layers;
    if (!Number.isSafeInteger(elements) || data.length === 0) throw new RangeError('Invalid terrain array size.');
    this.layerElements = data.length;
    this.layerBytes = data.byteLength;
    this.layers = layers;
    this.data = new data.constructor(elements);
    this.texture = new DataArrayTexture(this.data, width, height, layers);
    for (const key of ['format', 'type', 'colorSpace', 'magFilter', 'minFilter', 'wrapS', 'wrapT', 'flipY', 'unpackAlignment']) {
      this.texture[key] = template[key];
    }
    this.texture.name = template.name ? `${template.name}-layers` : 'terrain-slot-layers';
    this.texture.userData = { ...template.userData };
    this.dirty = new Set();
    this.device = null;
    this.renderer = null;
    this.initialized = false;
    this.disposed = false;
  }

  writeLayer(layer, pixels) {
    if (this.disposed) throw new Error('Terrain array is disposed.');
    if (!Number.isInteger(layer) || layer < 0 || layer >= this.layers) throw new RangeError('Invalid terrain layer.');
    if (!(pixels instanceof this.data.constructor) || pixels.length !== this.layerElements) {
      throw new Error('Terrain layer pixels must match the template layout.');
    }
    this.data.set(pixels, layer * this.layerElements);
    this.dirty.add(layer);
  }

  /** Logical payload bytes; full allocation/recovery must precede partial writes. */
  flush(renderer, maxBytes = Infinity) {
    if (this.disposed) throw new Error('Terrain array is disposed.');
    const device = renderer?.backend?.device;
    const manager = renderer?._textures;
    if (!renderer?.backend?.isWebGPUBackend || !device || !manager?.has || !manager?.get || !renderer.initTexture) {
      throw new Error('Terrain array upload requires the pinned WebGPU texture manager.');
    }
    if ((this.renderer && this.renderer !== renderer) || (this.device && this.device !== device)) {
      throw new Error('Create a new terrain array after renderer or device replacement.');
    }
    if (!(maxBytes >= 0)) throw new RangeError('Invalid terrain array upload budget.');
    if (this.layers > device.limits.maxTextureArrayLayers) throw new RangeError('Terrain array exceeds GPU layer limit.');
    this.renderer = renderer;
    this.device = device;
    const texture = this.texture;
    const resident = manager.has(texture) ? manager.get(texture) : null;
    const full = !this.initialized || !resident || resident.isDefaultTexture === true || resident.version !== texture.version;
    if (!full && this.dirty.size === 0) return { ready: true, bytes: 0, layers: 0 };
    const count = full ? this.layers : Math.min(this.dirty.size, Math.floor(maxBytes / this.layerBytes));
    const bytes = count * this.layerBytes;
    if (count === 0 || bytes > maxBytes) return { ready: false, bytes: 0, layers: 0 };
    texture.clearLayerUpdates();
    const selected = [];
    if (!full) for (const layer of this.dirty) {
      texture.addLayerUpdate(layer);
      selected.push(layer);
      if (selected.length === count) break;
    }
    try {
      texture.needsUpdate = true;
      renderer.initTexture(texture);
      const uploaded = manager.has(texture) ? manager.get(texture) : null;
      if (!uploaded || uploaded.isDefaultTexture === true || uploaded.version !== texture.version || texture.layerUpdates.size) {
        throw new Error('Terrain array upload was not consumed by the WebGPU manager.');
      }
    } catch (error) {
      this.initialized = false;
      texture.clearLayerUpdates();
      throw error;
    }
    this.initialized = true;
    if (full) this.dirty.clear();
    else for (const layer of selected) this.dirty.delete(layer);
    return { ready: this.dirty.size === 0, bytes, layers: count };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.texture.clearLayerUpdates();
    this.texture.dispose();
    this.dirty.clear();
    this.renderer = null;
    this.device = null;
  }
}
