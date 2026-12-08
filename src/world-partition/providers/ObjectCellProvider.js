/**
 * ObjectCellProvider — bridges placed world objects (ObjectMap / ObjectView) into
 * WorldPartitionManager cell residency with ref-counted shared model assets.
 */

export class ObjectCellProvider {
  constructor({ objectMap = null, objectView = null, resourceCache = null, chunkSize = 64 } = {}) {
    this.id = 'objects';
    this.objectMap = objectMap;
    this.objectView = objectView;
    this.resourceCache = resourceCache;
    this.chunkSize = chunkSize;
    this.cellAssets = new Map(); // cellKey -> string[]
    this.acquiredAssetsByCell = new Map(); // cellKey -> string[] (only assets actually acquired in uploadToGpu)
  }

  onAttach(manager) {
    this.resourceCache ??= manager.resourceCache;
  }

  async loadCell(cell) {
    const uniqueAssets = new Set();
    let objectCount = 0;
    if (this.objectMap && typeof this.objectMap.queryBounds === 'function') {
      const minX = cell.cx * this.chunkSize;
      const minZ = cell.cz * this.chunkSize;
      const maxX = minX + this.chunkSize - 1;
      const maxZ = minZ + this.chunkSize - 1;
      const objects = this.objectMap.queryBounds({ minX, minZ, maxX, maxZ }) ?? [];
      objectCount = objects.length;
      for (const obj of objects) {
        const key = obj?.definitionKey ?? obj?.typeKey;
        if (key) uniqueAssets.add(`object-model:${key}`);
      }
    }
    const assetIds = [...uniqueAssets];
    return {
      payload: { cellKey: cell.key, objectCount, assetIds },
      cpuBytes: objectCount * 1024,
      gpuBytes: objectCount * 4096,
    };
  }

  uploadToGpu(cell, payload) {
    const assetIds = payload?.assetIds ?? [];
    const acquired = [];
    if (this.resourceCache) {
      for (const assetId of assetIds) {
        this.resourceCache.acquire(assetId, { bytes: 32 * 1024 });
        acquired.push(assetId);
      }
    }
    if (acquired.length > 0) {
      this.acquiredAssetsByCell.set(cell.key, acquired);
    }
    return { gpuBytes: (payload?.objectCount ?? 0) * 4096 };
  }

  activateCell(cell, payload) {
    this.cellAssets.set(cell.key, payload?.assetIds ?? []);
  }

  retainCell() {}

  evictCell(cell) {
    this.cellAssets.delete(cell.key);
    const acquired = this.acquiredAssetsByCell.get(cell.key);
    this.acquiredAssetsByCell.delete(cell.key);
    if (acquired && this.resourceCache) {
      for (const assetId of acquired) {
        this.resourceCache.release(assetId);
      }
    }
  }
}
