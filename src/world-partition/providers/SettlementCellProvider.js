/**
 * SettlementCellProvider — separates canonical authoritative settlement identity
 * (`settlement:<id>`) from per-cell visual render fragments.
 *
 * A settlement spanning multiple cells keeps ONE authoritative entity in
 * AuthoritativeEntityIndex and attaches/detaches render fragments per WorldCell
 * while coordinating with SettlementSkyline (HLOD proxy).
 */

import { ENTITY_REF_PREFIX, createEntityRef } from '../CellManifest.js';

import { settlementRenderReadiness } from './SceneryRenderReadiness.js';
import { settlementCellPublication } from './SettlementCellPublication.js';

export class SettlementCellProvider {
  constructor({ settlementView = null, entityIndex = null, resourceCache = null } = {}) {
    this.id = 'settlements';
    this.readinessScope = 'partial-cell';
    this.settlementView = settlementView;
    this.entityIndex = entityIndex;
    this.resourceCache = resourceCache;
    // canonical settlementId -> Set<active cellKey>
    this.activeFragmentsBySettlement = new Map();
    this.cellFragments = new Map(); // cellKey -> Array<{ settlementId, ref, assetIds }>
    this.acquiredAssetsByCell = new Map(); // cellKey -> string[] (only assets actually acquired in uploadToGpu)
  }

  onAttach(manager) {
    this.entityIndex ??= manager.entityIndex;
    this.resourceCache ??= manager.resourceCache;
  }

  /**
   * Number of currently active visual cell fragments for a canonical settlement.
   */
  activeFragmentCount(settlementId) {
    return this.activeFragmentsBySettlement.get(String(settlementId))?.size ?? 0;
  }

  getRenderReadiness(cell, payload, { diagnostic = false } = {}) {
    const regional = settlementRenderReadiness(this.settlementView, diagnostic);
    if (!diagnostic || regional?.ready === true || !this.settlementView) return regional;
    const publication = settlementCellPublication(this.settlementView, cell);
    return { ...regional, ...publication, regionalScope: 'window' };
  }

  async loadCell(cell) {
    const settlementIds = this.entityIndex?.getSettlementsInCell(cell.key) ?? [];
    const fragments = settlementIds.map((settlementId) => ({
      settlementId,
      ref: createEntityRef(ENTITY_REF_PREFIX.SETTLEMENT, settlementId),
      assetIds: [`settlement-kit:${settlementId}`],
    }));

    return {
      payload: { cellKey: cell.key, fragments },
      cpuBytes: fragments.length * 32 * 1024,
      gpuBytes: fragments.length * 64 * 1024,
    };
  }

  uploadToGpu(cell, payload) {
    const assetIds = (payload?.fragments ?? []).flatMap(fragment => fragment.assetIds);
    this.resourceCache?.reconcileOwner(`${this.id}:${cell.key}`, assetIds);
    this.acquiredAssetsByCell.set(cell.key, assetIds);
    return { gpuBytes: (payload?.fragments?.length ?? 0) * 64 * 1024 };
  }

  onDetach() {
    for (const key of this.acquiredAssetsByCell.keys()) {
      this.resourceCache?.releaseOwner(`${this.id}:${key}`);
    }
    this.acquiredAssetsByCell.clear();
  }

  activateCell(cell, payload) {
    const fragments = payload?.fragments ?? [];
    this.cellFragments.set(cell.key, fragments);
    for (const frag of fragments) {
      let set = this.activeFragmentsBySettlement.get(frag.settlementId);
      if (!set) {
        set = new Set();
        this.activeFragmentsBySettlement.set(frag.settlementId, set);
      }
      set.add(cell.key);
    }
  }

  retainCell() {
    // Keep settlement fragments warm during retention hysteresis.
  }

  evictCell(cell, payload) {
    const fragments = payload?.fragments ?? this.cellFragments.get(cell.key) ?? [];
    this.cellFragments.delete(cell.key);
    for (const frag of fragments) {
      const set = this.activeFragmentsBySettlement.get(frag.settlementId);
      if (set) {
        set.delete(cell.key);
        if (set.size === 0) this.activeFragmentsBySettlement.delete(frag.settlementId);
      }
    }
    this.acquiredAssetsByCell.delete(cell.key);
    this.resourceCache?.releaseOwner(`${this.id}:${cell.key}`);
  }
}
