/**
 * ObjectCellProvider — bridges placed world objects (ObjectMap / ObjectView) into
 * WorldPartitionManager cell residency with ref-counted shared model assets.
 */

import { objectRenderReadiness } from './ObjectRenderReadiness.js';

export class ObjectCellProvider {
  constructor({ objectMap = null, objectView = null, resourceCache = null, chunkSize = 64 } = {}) {
    this.id = 'objects';
    this.readinessScope = 'partial-cell';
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

  objectsInCell(cell) {
    if (typeof this.objectMap?.queryBounds !== 'function') return null;
    const minX = cell.cx * this.chunkSize;
    const minZ = cell.cz * this.chunkSize;
    return this.objectMap.queryBounds({ minX, minZ,
      maxX: minX + this.chunkSize - 1, maxZ: minZ + this.chunkSize - 1 });
  }

  getRenderReadiness(cell) {
    if (!this.objectView) return null;
    const objects = this.objectsInCell(cell);
    if (!objects) return { ready: null, reason: 'object-map-unverified' };
    return objectRenderReadiness(this.objectView, objects);
  }

  async loadCell(cell) {
    const uniqueAssets = new Set();
    const objects = this.objectsInCell(cell) ?? [];
    const objectCount = objects.length;
    for (const obj of objects) {
      const key = obj?.definitionKey ?? obj?.typeKey;
      if (key) uniqueAssets.add(`object-model:${key}`);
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
    this.resourceCache?.reconcileOwner(`${this.id}:${cell.key}`, assetIds);
    this.acquiredAssetsByCell.set(cell.key, assetIds);
    return { gpuBytes: (payload?.objectCount ?? 0) * 4096 };
  }

  onDetach() {
    for (const key of this.acquiredAssetsByCell.keys()) {
      this.resourceCache?.releaseOwner(`${this.id}:${key}`);
    }
    this.acquiredAssetsByCell.clear();
  }

  activateCell(cell, payload) {
    this.cellAssets.set(cell.key, payload?.assetIds ?? []);
  }

  retainCell() {}

  evictCell(cell) {
    this.cellAssets.delete(cell.key);
    this.acquiredAssetsByCell.delete(cell.key);
    this.resourceCache?.releaseOwner(`${this.id}:${cell.key}`);
  }
}
