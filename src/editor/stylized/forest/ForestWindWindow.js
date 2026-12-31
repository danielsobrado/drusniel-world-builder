import { livingAtSlot, sampleLiving, WIND } from './LivingForest.js';

// Snap to the same canonical lattice as the gust pass. Open air is the neutral value.
export class ForestWindWindow {
  constructor(span, size) {
    this.size = size;
    this.step = span / size;
    this.data = new Uint8Array(size * size).fill(255);
    this.tiles = new Map();
  }

  update(center, slots) {
    const { size, step, tiles, data } = this;
    const west = center.x - (size - 1) * step / 2;
    const south = center.z - (size - 1) * step / 2;
    const reset = west !== this.west || south !== this.south;
    const dx = Math.round((west - this.west) / step), dz = Math.round((south - this.south) / step);
    const slide = reset && Math.abs(dx) < size && Math.abs(dz) < size;
    if (slide) {
      this.previous ??= new Uint8Array(data.length);
      this.previous.set(data);
    }
    let changed = reset;
    if (reset) {
      this.previousTiles ??= new Set();
      this.previousTiles.clear();
      if (slide) for (const tile of tiles.values()) this.previousTiles.add(tile);
      tiles.clear();
      data.fill(255);
      this.west = west;
      this.south = south;
    }
    for (const [slot, tile] of tiles) {
      if (!slot.loading && livingAtSlot(slot) === tile && slots.includes(slot)) continue;
      this.paint(tile, false);
      tiles.delete(slot);
      changed = true;
    }
    for (const slot of slots) {
      if (slot.loading || tiles.has(slot)) continue;
      const tile = livingAtSlot(slot);
      const reuse = slide && this.previousTiles.has(tile);
      if (!tile || !this.paint(tile, true, reuse ? dx : size, reuse ? dz : size)) continue;
      tiles.set(slot, tile);
      changed = true;
    }
    this.previousTiles?.clear();
    return changed;
  }

  paint(tile, present, dx = this.size, dz = this.size) {
    const { size, step, west, south, data } = this;
    const x0 = Math.max(0, Math.ceil((tile.west - west) / step));
    const x1 = Math.min(size, Math.ceil((tile.west + tile.span - west) / step));
    const z0 = Math.max(0, Math.floor((tile.north - tile.span - south) / step) + 1);
    const z1 = Math.min(size, Math.floor((tile.north - south) / step) + 1);
    if (x0 >= x1 || z0 >= z1) return false;
    for (let j = z0; j < z1; j++) {
      const row = j * size;
      if (!present) {
        data.fill(255, row + x0, row + x1);
        continue;
      }
      for (let i = x0; i < x1; i++) {
        const x = i + dx, z = j + dz;
        data[row + i] = x >= 0 && z >= 0 && x < size && z < size
          ? this.previous[z * size + x]
          : Math.round(sampleLiving(tile, west + i * step, south + j * step, WIND) * 255);
      }
    }
    return true;
  }
}
