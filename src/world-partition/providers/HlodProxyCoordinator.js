/**
 * HlodProxyCoordinator — enforces atomic proxy-to-detail handoffs so an unloaded
 * or failing cell never leaves a visible LOD hole.
 *
 * Lifecycle:
 *   proxy visible
 *     -> near cell CPU_READY (proxy still visible)
 *     -> near cell GPU_READY (proxy still visible)
 *     -> atomic handoff: near cell ACTIVE -> proxy hidden
 *
 * Reverse on eviction:
 *   proxy restored visible -> near cell EVICTING -> UNLOADED
 */

export class HlodProxyCoordinator {
  constructor({
    onProxyVisibilityChange = null,
  } = {}) {
    this.onProxyVisibilityChange = onProxyVisibilityChange;
    this.proxies = new Map(); // cellKey -> { visible, detailActive, handoffCount }
    this.holeCount = 0;
  }

  ensureEntry(cellKey) {
    let entry = this.proxies.get(cellKey);
    if (!entry) {
      entry = { visible: true, detailActive: false, handoffCount: 0 };
      this.proxies.set(cellKey, entry);
    }
    return entry;
  }

  isProxyVisible(cellKey) {
    return this.proxies.get(cellKey)?.visible ?? true;
  }

  onCellActivated(cell) {
    const entry = this.ensureEntry(cell.key);
    entry.detailActive = true;
    if (entry.visible) {
      entry.visible = false;
      entry.handoffCount += 1;
      cell.proxyVisible = false;
      this.onProxyVisibilityChange?.(cell.key, false, cell);
    }
  }

  onCellEvicting(cell) {
    const entry = this.ensureEntry(cell.key);
    if (!entry.visible) {
      entry.visible = true;
      entry.handoffCount += 1;
      cell.proxyVisible = true;
      this.onProxyVisibilityChange?.(cell.key, true, cell);
    }
    entry.detailActive = false;
  }

  onCellFailed(cell) {
    const entry = this.ensureEntry(cell.key);
    entry.detailActive = false;
    if (!entry.visible) {
      entry.visible = true;
      cell.proxyVisible = true;
      this.onProxyVisibilityChange?.(cell.key, true, cell);
    }
  }

  /**
   * Verify invariant: every tracked cell has either its proxy visible OR its detail active.
   */
  verifyNoHoles() {
    let holes = 0;
    for (const entry of this.proxies.values()) {
      if (!entry.visible && !entry.detailActive) holes += 1;
    }
    this.holeCount += holes;
    return holes === 0;
  }

  getStats() {
    let proxiesVisible = 0;
    let detailsActive = 0;
    let handoffCount = 0;
    for (const entry of this.proxies.values()) {
      if (entry.visible) proxiesVisible += 1;
      if (entry.detailActive) detailsActive += 1;
      handoffCount += entry.handoffCount;
    }
    return {
      trackedCells: this.proxies.size,
      proxiesVisible,
      detailsActive,
      handoffCount,
      holeCount: this.holeCount,
    };
  }

  clear() {
    this.proxies.clear();
    this.holeCount = 0;
  }
}
