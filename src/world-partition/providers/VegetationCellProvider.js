/**
 * VegetationCellProvider — brings StylizedSurfaceView vegetation residency
 * (meadow grass, trees, bushes, rocks, flowers, ground details) under WorldPartitionManager.
 */

export class VegetationCellProvider {
  constructor({ stylizedSurface = null, resourceCache = null } = {}) {
    this.id = 'vegetation';
    this.stylizedSurface = stylizedSurface;
    this.resourceCache = resourceCache;
    this.residentCells = new Map(); // cellKey -> { materialKeys, assetIds }
  }

  onAttach(manager) {
    this.resourceCache ??= manager.resourceCache;
  }

  async loadCell(cell) {
    // Vegetation scatter data is derived deterministically from the world store / prepared placement.
    const prepared = this.stylizedSurface?.terrainView?.preparedPlacement;
    const hasPrepared = Boolean(prepared?.has?.(cell.cx, cell.cz));
    return {
      payload: {
        cellKey: cell.key,
        cx: cell.cx,
        cz: cell.cz,
        hasPrepared,
        assetIds: [],
      },
      cpuBytes: hasPrepared ? 64 * 1024 : 16 * 1024,
      gpuBytes: 0,
    };
  }

  prepareShaders(cell, payload) {
    if (!this.stylizedSurface || !payload) return;
    // Notify variant residency of upcoming cell so only required biome tree/bush variants warm up.
    if (this.stylizedSurface.variantResidency) {
      this.stylizedSurface.variantResidency.predictedFocus = {
        chunkX: cell.cx,
        chunkZ: cell.cz,
      };
    }
  }

  uploadToGpu(cell, payload) {
    if (payload?.assetIds && this.resourceCache) {
      for (const assetId of payload.assetIds) {
        this.resourceCache.acquire(assetId);
      }
    }
    return { gpuBytes: payload?.hasPrepared ? 128 * 1024 : 32 * 1024 };
  }

  activateCell(cell, payload) {
    this.residentCells.set(cell.key, payload ?? { cellKey: cell.key, assetIds: [] });
  }

  retainCell() {
    // Keep vegetation instances warm during hysteresis window to avoid scatter rebuild churn.
  }

  evictCell(cell, payload) {
    const entry = payload ?? this.residentCells.get(cell.key);
    this.residentCells.delete(cell.key);
    if (entry?.assetIds && this.resourceCache) {
      for (const assetId of entry.assetIds) {
        this.resourceCache.release(assetId);
      }
    }
  }
}
