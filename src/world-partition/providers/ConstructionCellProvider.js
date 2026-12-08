/**
 * ConstructionCellProvider — registers player-authored semantic constructions and
 * compound castles with WorldPartitionManager and HlodProxyCoordinator.
 */

export class ConstructionCellProvider {
  constructor({
    constructionStore = null,
    constructionView = null,
    compoundHlodView = null,
    resourceCache = null,
  } = {}) {
    this.id = 'constructions';
    this.readinessScope = 'cell';
    this.constructionStore = constructionStore;
    this.constructionView = constructionView;
    this.compoundHlodView = compoundHlodView;
    this.resourceCache = resourceCache;
    this.activeCells = new Map(); // cellKey -> string[] recordIds
  }

  onAttach(manager) {
    this.resourceCache ??= manager.resourceCache;
  }

  onDetach() {
    for (const cellKey of this.activeCells.keys()) {
      this.resourceCache?.releaseOwner(`${this.id}:${cellKey}`);
    }
    this.activeCells.clear();
  }

  #recordsInCell(cell) {
    const index = this.constructionView?.residency?.index;
    if (!index || !cell?.bounds) return [];
    const ids = new Set();
    index.idsForBounds(cell.bounds, 0, ids);
    return [...ids];
  }

  getRenderReadiness(cell) {
    const ids = this.#recordsInCell(cell);
    if (ids.length === 0) {
      return { ready: true, reason: 'no-constructions-in-cell', count: 0 };
    }
    let readyCount = 0;
    for (const id of ids) {
      const coveredByHlod = this.compoundHlodView?.coversRecord?.(id) === true;
      const entry = this.constructionView?.entries?.get(id);
      if (coveredByHlod || entry?.shellMesh) readyCount += 1;
    }
    return {
      ready: readyCount === ids.length,
      blocking: false,
      reason: readyCount === ids.length ? 'construction-covered' : 'construction-preparing',
      count: ids.length,
      readyCount,
    };
  }

  async loadCell(cell) {
    const recordIds = this.#recordsInCell(cell);
    return {
      payload: { cellKey: cell.key, recordIds },
      cpuBytes: recordIds.length * 16 * 1024,
      gpuBytes: recordIds.length * 32 * 1024,
    };
  }

  uploadToGpu(cell, payload) {
    const assetIds = (payload?.recordIds ?? []).map(id => `construction:${id}`);
    this.resourceCache?.reconcileOwner(`${this.id}:${cell.key}`, assetIds);
    return { gpuBytes: assetIds.length * 32 * 1024 };
  }

  activateCell(cell, payload) {
    this.activeCells.set(cell.key, payload?.recordIds ?? []);
  }

  retainCell() {}

  evictCell(cell) {
    this.activeCells.delete(cell.key);
    this.resourceCache?.releaseOwner(`${this.id}:${cell.key}`);
  }
}
