/**
 * HlodProxyCoordinator — enforces atomic proxy-to-detail handoffs across both
 * flat WorldCells and hierarchical multi-cell / site-local HLOD clusters so an
 * unloaded, preparing, or failing child never leaves a visible LOD hole.
 *
 * Two-Phase GPU-Ready Handoff:
 *   Approaching (Proxy -> Detail):
 *     1. Proxy visible while child is REQUESTED / CPU_READY / warming shaders
 *     2. Child reaches GPU_READY & published (`onChildGpuReady` / `onChildActivated`)
 *     3. Once ALL children of `proxyId` are active (and `wantedByLod` is false),
 *        `proxy.visible` flips to `false` on a frame boundary.
 *   Retreating / Evicting / Failing (Detail -> Proxy):
 *     1. Proxy is restored `visible = true` BEFORE any child evicts or retires rows.
 *     2. On worker or draw-prep failure (`onChildFailed`), proxy immediately retains
 *        or restores visibility.
 */

import { PerfCounters } from '../../editor/performance/qa/PerfCounters.js';

function normalizeChildSet(children) {
  const set = new Set();
  if (!children) return set;
  for (const child of children) {
    if (typeof child === 'string' && child.length > 0) set.add(child);
  }
  return set;
}

export class HlodProxyCoordinator {
  constructor({
    onProxyVisibilityChange = null,
  } = {}) {
    this.onProxyVisibilityChange = onProxyVisibilityChange;
    // Flat cell coverage map (kept compatible with WorldPartitionManager cell callbacks)
    this.proxies = new Map(); // cellKey -> { visible, detailActive, handoffCount }
    // Hierarchical parent -> children coverage graph
    this.nodes = new Map(); // proxyId -> HlodProxyNode
    this.childToParents = new Map(); // childKey -> Set<proxyId>
    this.holeCount = 0;
  }

  // ---------------------------------------------------------------------------
  // Flat Cell Coverage API
  // ---------------------------------------------------------------------------

  ensureEntry(cellKey) {
    let entry = this.proxies.get(cellKey);
    if (!entry) {
      entry = { visible: true, detailActive: false, handoffCount: 0 };
      this.proxies.set(cellKey, entry);
    }
    return entry;
  }

  isProxyVisible(cellKey) {
    if (this.nodes.has(cellKey)) {
      return this.nodes.get(cellKey).visible;
    }
    return this.proxies.get(cellKey)?.visible ?? true;
  }

  onCellActivated(cell) {
    const key = typeof cell === 'string' ? cell : cell.key;
    const entry = this.ensureEntry(key);
    entry.detailActive = true;
    if (entry.visible) {
      entry.visible = false;
      entry.handoffCount += 1;
      if (cell && typeof cell === 'object') cell.proxyVisible = false;
      this.onProxyVisibilityChange?.(key, false, cell);
    }
    this.onChildGpuReady(key);
  }

  onCellEvicting(cell) {
    const key = typeof cell === 'string' ? cell : cell.key;
    // Restore hierarchical parent proxies BEFORE child evicts
    this.onChildEvicting(key);
    const entry = this.ensureEntry(key);
    if (!entry.visible) {
      entry.visible = true;
      entry.handoffCount += 1;
      if (cell && typeof cell === 'object') cell.proxyVisible = true;
      this.onProxyVisibilityChange?.(key, true, cell);
    }
    entry.detailActive = false;
  }

  onCellFailed(cell) {
    const key = typeof cell === 'string' ? cell : cell.key;
    this.onChildFailed(key);
    const entry = this.ensureEntry(key);
    entry.detailActive = false;
    if (!entry.visible) {
      entry.visible = true;
      if (cell && typeof cell === 'object') cell.proxyVisible = true;
      this.onProxyVisibilityChange?.(key, true, cell);
    }
  }

  // ---------------------------------------------------------------------------
  // Hierarchical Proxy Node API
  // ---------------------------------------------------------------------------

  registerProxyNode(proxyId, {
    children = [],
    parentId = null,
    domain = 'generic',
    proxyReady = true,
    wantedByLod = false,
    occluded = false,
    onVisibilityChange = null,
  } = {}) {
    if (typeof proxyId !== 'string' || proxyId.length === 0) {
      throw new Error('HlodProxyCoordinator.registerProxyNode requires a non-empty string proxyId.');
    }
    const existing = this.nodes.get(proxyId);
    if (existing) {
      this.#unlinkNodeChildren(proxyId, existing.children);
    }

    const childSet = normalizeChildSet(children);
    const activeChildren = new Set();
    for (const childKey of childSet) {
      if (this.#isChildCurrentlyCovered(childKey)) {
        activeChildren.add(childKey);
      }
    }

    const node = {
      id: proxyId,
      domain,
      parentId,
      children: childSet,
      activeChildren,
      proxyReady: Boolean(proxyReady),
      wantedByLod: Boolean(wantedByLod),
      occluded: Boolean(occluded),
      suppressedByParent: false,
      visible: true,
      handoffCount: existing?.handoffCount ?? 0,
      onVisibilityChange,
    };

    this.nodes.set(proxyId, node);
    this.#linkNodeChildren(proxyId, childSet);
    if (parentId && this.nodes.has(parentId)) {
      const parent = this.nodes.get(parentId);
      if (!parent.children.has(proxyId)) {
        parent.children.add(proxyId);
        this.#linkNodeChildren(parentId, new Set([proxyId]));
      }
    }
    this.#reconcileNode(node, { initial: !existing });
    return node;
  }

  unregisterProxyNode(proxyId) {
    const node = this.nodes.get(proxyId);
    if (!node) return false;
    this.#unlinkNodeChildren(proxyId, node.children);
    this.nodes.delete(proxyId);
    // Child proxies this node suppressed must draw again, or they leave a hole.
    for (const childKey of node.children) {
      const childNode = this.nodes.get(childKey);
      if (childNode?.suppressedByParent) {
        childNode.suppressedByParent = false;
        this.#emitNodeVisibility(childNode);
      }
    }
    const parents = this.childToParents.get(proxyId);
    if (parents) {
      for (const parentId of parents) {
        const parent = this.nodes.get(parentId);
        if (parent) {
          parent.activeChildren.delete(proxyId);
          this.#reconcileNode(parent);
        }
      }
    }
    return true;
  }

  getNode(proxyId) {
    return this.nodes.get(proxyId) ?? null;
  }

  isNodeProxyVisible(proxyId) {
    const node = this.nodes.get(proxyId);
    if (!node) return false;
    return node.visible && !node.occluded && !node.suppressedByParent;
  }

  setProxyChildren(proxyId, children) {
    const node = this.nodes.get(proxyId);
    if (!node) return false;
    this.#unlinkNodeChildren(proxyId, node.children);
    node.children = normalizeChildSet(children);
    const nextActive = new Set();
    for (const childKey of node.children) {
      if (node.activeChildren.has(childKey) || this.#isChildCurrentlyCovered(childKey)) {
        nextActive.add(childKey);
      }
    }
    node.activeChildren = nextActive;
    this.#linkNodeChildren(proxyId, node.children);
    this.#reconcileNode(node);
    return true;
  }

  setProxyGpuReady(proxyId, ready) {
    const node = this.nodes.get(proxyId);
    if (!node) return false;
    const next = Boolean(ready);
    if (node.proxyReady === next) return false;
    node.proxyReady = next;
    this.#reconcileNode(node);
    return true;
  }

  /**
   * Update whether SSE/distance selects the proxy over its children.
   * When `wanted = true`, the proxy stays visible even if children are still retiring.
   * When `wanted = false`, the proxy STILL stays visible until every child reports GPU_READY!
   */
  setProxyWanted(proxyId, wanted) {
    const node = this.nodes.get(proxyId);
    if (!node) return false;
    const next = Boolean(wanted);
    if (node.wantedByLod === next) return false;
    node.wantedByLod = next;
    this.#reconcileNode(node);
    return true;
  }

  setProxyOccluded(proxyId, occluded) {
    const node = this.nodes.get(proxyId);
    if (!node) return false;
    const next = Boolean(occluded);
    if (node.occluded === next) return false;
    node.occluded = next;
    this.#emitNodeVisibility(node);
    return true;
  }

  onChildGpuReady(childKey) {
    const parents = this.childToParents.get(childKey);
    if (!parents) return;
    for (const parentId of parents) {
      const parent = this.nodes.get(parentId);
      if (!parent || !parent.children.has(childKey)) continue;
      if (!parent.activeChildren.has(childKey)) {
        parent.activeChildren.add(childKey);
        this.#reconcileNode(parent);
      }
    }
  }

  onChildActivated(childKey) {
    this.onChildGpuReady(childKey);
  }

  onChildEvicting(childKey) {
    const parents = this.childToParents.get(childKey);
    if (!parents) return;
    for (const parentId of parents) {
      const parent = this.nodes.get(parentId);
      if (!parent) continue;
      if (parent.activeChildren.delete(childKey)) {
        this.#reconcileNode(parent);
      }
    }
  }

  onChildFailed(childKey) {
    this.onChildEvicting(childKey);
  }

  #isChildCurrentlyCovered(childKey) {
    const childNode = this.nodes.get(childKey);
    if (childNode) {
      return this.#nodeHasCompleteCoverage(childNode);
    }
    return this.proxies.get(childKey)?.detailActive === true;
  }

  #allChildrenCovered(node) {
    return node.children.size > 0 && node.activeChildren.size >= node.children.size;
  }

  #nodeHasCompleteCoverage(node) {
    return (node.proxyReady && node.visible) || this.#allChildrenCovered(node);
  }

  #linkNodeChildren(proxyId, childSet) {
    for (const childKey of childSet) {
      let parents = this.childToParents.get(childKey);
      if (!parents) {
        parents = new Set();
        this.childToParents.set(childKey, parents);
      }
      parents.add(proxyId);
    }
  }

  #unlinkNodeChildren(proxyId, childSet) {
    for (const childKey of childSet) {
      const parents = this.childToParents.get(childKey);
      if (!parents) continue;
      parents.delete(proxyId);
      if (parents.size === 0) this.childToParents.delete(childKey);
    }
  }

  #reconcileNode(node, { initial = false } = {}) {
    const allChildrenCovered = this.#allChildrenCovered(node);
    // Proxy stays logically visible whenever LOD wants it OR children are not yet 100% GPU-ready.
    const nextLogicalVisible = node.wantedByLod || !allChildrenCovered;
    const changed = node.visible !== nextLogicalVisible;
    node.visible = nextLogicalVisible;
    if (changed && !initial) {
      node.handoffCount += 1;
    }

    // If this parent proxy is ready and active, suppress direct child proxy nodes so L2 & L1 never double-draw.
    const suppressesChildProxies = node.proxyReady && node.visible && !node.suppressedByParent;
    for (const childKey of node.children) {
      const childNode = this.nodes.get(childKey);
      if (childNode && childNode.suppressedByParent !== suppressesChildProxies) {
        childNode.suppressedByParent = suppressesChildProxies;
        this.#emitNodeVisibility(childNode);
      }
    }

    if (changed || initial) {
      this.#emitNodeVisibility(node);
    }

    // Propagate coverage state upward to any L2+ parent proxy
    const parents = this.childToParents.get(node.id);
    if (parents) {
      const covered = this.#nodeHasCompleteCoverage(node);
      for (const parentId of parents) {
        const parent = this.nodes.get(parentId);
        if (!parent || !parent.children.has(node.id)) continue;
        const had = parent.activeChildren.has(node.id);
        if (covered && !had) {
          parent.activeChildren.add(node.id);
          this.#reconcileNode(parent);
        } else if (!covered && had) {
          parent.activeChildren.delete(node.id);
          this.#reconcileNode(parent);
        }
      }
    }
  }

  #emitNodeVisibility(node) {
    const renderVisible = node.proxyReady && node.visible && !node.occluded && !node.suppressedByParent;
    node.onVisibilityChange?.(node.id, renderVisible, node);
    this.onProxyVisibilityChange?.(node.id, renderVisible, node);
  }

  /**
   * Verify invariant:
   *  - Every tracked flat cell has `(entry.visible || entry.detailActive)`.
   *  - Every ready hierarchical proxy node has `(node.visible || allChildrenCovered || node.suppressedByParent)`.
   *    (Intentional terrain-horizon occlusion sets `node.occluded = true` while preserving logical `node.visible = true`.)
   */
  verifyNoHoles() {
    let holes = 0;
    for (const entry of this.proxies.values()) {
      if (!entry.visible && !entry.detailActive) holes += 1;
    }
    for (const node of this.nodes.values()) {
      if (!node.proxyReady || node.suppressedByParent) continue;
      if (!node.visible && !this.#allChildrenCovered(node)) {
        holes += 1;
      }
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
    let nodesVisible = 0;
    let nodesOccluded = 0;
    for (const node of this.nodes.values()) {
      if (this.isNodeProxyVisible(node.id)) nodesVisible += 1;
      if (node.occluded) nodesOccluded += 1;
      if (this.#allChildrenCovered(node) && !node.visible) detailsActive += 1;
      handoffCount += node.handoffCount;
    }
    return {
      trackedCells: this.proxies.size,
      trackedNodes: this.nodes.size,
      proxiesVisible: proxiesVisible + nodesVisible,
      nodesVisible,
      nodesOccluded,
      detailsActive,
      handoffCount,
      holeCount: this.holeCount,
    };
  }

  publishToPerfCounters() {
    const stats = this.getStats();
    PerfCounters.set('hlodProxiesVisible', stats.proxiesVisible);
    PerfCounters.set('hlodNodesOccluded', stats.nodesOccluded);
    PerfCounters.set('hlodHandoffCount', stats.handoffCount);
    PerfCounters.set('hlodHoleCount', stats.holeCount);
    return stats;
  }

  clear() {
    this.proxies.clear();
    this.nodes.clear();
    this.childToParents.clear();
    this.holeCount = 0;
  }
}
