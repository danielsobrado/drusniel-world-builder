const RETAINED_ORIGINS = 2;

/** Raw samples for a fixed polar grid. Shading is always recomputed. */
export class FarTerrainSampleCache {
  constructor(vertexCount) {
    this.vertexCount = vertexCount;
    this.origins = new Map();
    this.current = null;
    this.hits = 0;
    this.misses = 0;
  }

  select(originX, originZ, tileSize) {
    const key = `${originX}:${originZ}:${tileSize}`;
    let entry = this.origins.get(key);
    if (entry) this.origins.delete(key);
    else {
      if (this.origins.size >= RETAINED_ORIGINS) {
        const oldest = this.origins.keys().next().value;
        entry = this.origins.get(oldest);
        this.origins.delete(oldest);
        entry.valid.fill(0);
      } else {
        entry = {
          heights: new Float64Array(this.vertexCount),
          tiles: new Int32Array(this.vertexCount),
          valid: new Uint8Array(this.vertexCount),
        };
      }
    }
    this.origins.set(key, entry);
    this.current = entry;
  }

  get byteLength() {
    let bytes = 0;
    for (const entry of this.origins.values()) {
      bytes += entry.heights.byteLength + entry.tiles.byteLength + entry.valid.byteLength;
    }
    return bytes;
  }

  sample(index, x, z, generator) {
    const entry = this.current;
    if (entry.valid[index]) {
      this.hits++;
      return { height: entry.heights[index], tileId: entry.tiles[index] };
    }
    const result = generator.sampleMacroColumn(x, z);
    entry.heights[index] = result.height;
    entry.tiles[index] = result.tileId;
    entry.valid[index] = 1;
    this.misses++;
    return result;
  }

  clear() {
    this.origins.clear();
    this.current = null;
    this.hits = 0;
    this.misses = 0;
  }
}
