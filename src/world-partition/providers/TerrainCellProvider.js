import { rendererMemoryPressure } from '../RendererMemoryPressure.js';
import { terrainMemoryDiagnostics } from './ResourceMemoryDiagnostics.js';
/**
 * TerrainCellProvider — adapts Drusniel's WorkerBackedWorldStore and InfiniteTerrainView
 * to the WorldPartitionManager provider contract without breaking the existing fixed
 * terrain slot pool or TerrainCommitQueue semantics.
 */

import { terrainRenderReadiness } from './TerrainRenderReadiness.js';

function estimatePageCpuBytes(page) {
  if (!page || typeof page !== 'object') return 0;
  let bytes = 0;
  const fields = [
    'tiles', 'heights', 'tilePixels', 'surfaceMaskPixels',
    'surfaceMaskTexturePixels', 'waterFieldPixels', 'waterFlowPixels', 'waterAppearancePixels',
  ];
  for (const field of fields) {
    if (ArrayBuffer.isView(page[field])) bytes += page[field].byteLength;
  }
  return bytes;
}

function estimatePageGpuBytes(page) {
  if (!page || typeof page !== 'object') return 0;
  return (page.tilePixels?.byteLength ?? 0)
    + (page.surfaceMaskTexturePixels?.byteLength ?? page.surfaceMaskPixels?.byteLength ?? 0)
    + (page.heights?.byteLength ?? 0);
}

export class TerrainCellProvider {
  constructor({ worldStore, terrainView = null } = {}) {
    this.id = 'terrain';
    this.worldStore = worldStore;
    this.terrainView = terrainView;
    this.activeCells = new Set();
  }

  onAttach(manager) { this.manager = manager; }
  onDetach() { this.manager = null; }

  async loadCell(cell) {
    if (!this.worldStore?.requestChunk) {
      return { payload: null, cpuBytes: 0, gpuBytes: 0 };
    }
    const page = await this.worldStore.requestChunk(cell.cx, cell.cz, {
      priority: cell.priorityTier,
    });
    return {
      payload: page,
      cpuBytes: estimatePageCpuBytes(page),
      gpuBytes: estimatePageGpuBytes(page),
    };
  }

  prepareShaders(cell) {
    // When InfiniteTerrainView has drawPreparation attached, terrain material compilation
    // is already staged per slot; this hook lets the central scheduler account for it.
    if (!this.terrainView?.slots) return;
    const slot = this.terrainView.slots.find((s) => s.key === cell.key);
    if (slot && slot.page && this.terrainView.sharedTerrainMaterial) {
      this.terrainView.selectTerrainMaterial?.(slot);
    }
  }

  getRendererMemoryPressure(wasActive) {
    return rendererMemoryPressure(this.terrainView?.renderer,
      this.terrainView?.stylizedSurface?.regionalResources?.settings, wasActive);
  }

  getMemoryDiagnostics() {
    return terrainMemoryDiagnostics(this.terrainView, this.worldStore, [...(this.manager?.cells.values() ?? [])].map(cell => cell.providers.get(this.id)?.payload));
  }

  getRenderReadiness(cell, page) {
    return terrainRenderReadiness(this.terrainView, cell, page);
  }

  uploadToGpu(cell, page) {
    return { gpuBytes: estimatePageGpuBytes(page) };
  }

  activateCell(cell) {
    this.activeCells.add(cell.key);
  }

  retainCell() {
    // Retained terrain slots stay warm in the slot pool for hysteresis.
  }

  evictCell(cell) {
    this.activeCells.delete(cell.key);
    // Do not cancel a chunk request that InfiniteTerrainView still owns in its slot pool.
    const ownedByTerrainSlot = Boolean(
      this.terrainView?.slots?.some((slot) => slot.key === cell.key || slot.activeDescriptor?.key === cell.key),
    );
    if (!ownedByTerrainSlot && typeof this.worldStore?.cancelChunk === 'function') {
      this.worldStore.cancelChunk(cell.cx, cell.cz);
    }
  }

  disposeStalePayload() {
    // Terrain pages live in WorkerBackedWorldStore's bounded LRU cache.
  }
}
