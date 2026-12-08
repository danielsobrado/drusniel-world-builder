/**
 * VegetationCellProvider — brings StylizedSurfaceView vegetation residency
 * (meadow grass, trees, bushes, rocks, flowers, ground details) under WorldPartitionManager.
 */

import { vegetationRenderReadiness } from './SceneryRenderReadiness.js';
import { vegetationCellPublication } from './VegetationCellPublication.js';

export class VegetationCellProvider {
  constructor({ stylizedSurface = null, resourceCache = null } = {}) {
    this.id = 'vegetation';
    this.readinessScope = 'partial-cell';
    this.stylizedSurface = stylizedSurface;
    this.resourceCache = resourceCache;
    this.residentCells = new Map(); // cellKey -> { materialKeys, assetIds }
    this.acquiredAssetsByCell = new Map(); // cellKey -> string[] (only assets actually acquired in uploadToGpu)
  }

  onAttach(manager) {
    this.resourceCache ??= manager.resourceCache;
  }

  getRenderReadiness(cell, payload, { diagnostic = false } = {}) {
    const regional = vegetationRenderReadiness(this.stylizedSurface, diagnostic);
    if (!diagnostic || regional?.ready === true || !this.stylizedSurface) return regional;
    const publication = vegetationCellPublication(this.stylizedSurface, cell);
    return { ...regional, ...publication, regionalScope: 'window' };
  }

  async loadCell(cell) {
    // Vegetation scatter data is derived deterministically from the world store / prepared placement.
    const prepared = this.stylizedSurface?.terrainView?.preparedPlacement;
    const hasPrepared = Boolean(prepared?.get?.(cell.cx, cell.cz));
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

  uploadToGpu(cell, payload) {
    const acquired = [];
    if (payload?.assetIds && this.resourceCache) {
      for (const assetId of payload.assetIds) {
        this.resourceCache.acquire(assetId);
        acquired.push(assetId);
      }
    }
    if (acquired.length > 0) {
      this.acquiredAssetsByCell.set(cell.key, acquired);
    }
    return { gpuBytes: payload?.hasPrepared ? 128 * 1024 : 32 * 1024 };
  }

  activateCell(cell, payload) {
    this.residentCells.set(cell.key, payload ?? { cellKey: cell.key, assetIds: [] });
  }

  retainCell() {
    // Keep vegetation instances warm during hysteresis window to avoid scatter rebuild churn.
  }

  evictCell(cell) {
    this.residentCells.delete(cell.key);
    const acquired = this.acquiredAssetsByCell.get(cell.key);
    this.acquiredAssetsByCell.delete(cell.key);
    if (acquired && this.resourceCache) {
      for (const assetId of acquired) {
        this.resourceCache.release(assetId);
      }
    }
  }
}
