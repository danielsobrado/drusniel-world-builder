/**
 * Reference-counted shared resource cache for GLBs, textures, geometries, and materials.
 *
 * Cell eviction calls `release(assetId)` — never `.dispose()` directly on shared assets.
 * Only resources with `refCount === 0` and `!pinned` are eligible for cache eviction.
 */

export class ResourceRefCache {
  constructor({
    maxCacheBytes = 256 * 1024 * 1024,
    now = () => performance.now(),
  } = {}) {
    this.maxCacheBytes = maxCacheBytes;
    this.now = now;
    this.entries = new Map();
    this.totalBytes = 0;
    this.logicalOwners = new Map();
    this.logicalRefs = new Map();
  }

  get size() {
    return this.entries.size;
  }

  has(assetId) {
    return this.entries.has(assetId);
  }

  get(assetId) {
    const entry = this.entries.get(assetId);
    if (!entry) return null;
    entry.lastUsedAt = this.now();
    return entry.resource;
  }

  refCount(assetId) {
    return (this.entries.get(assetId)?.refCount ?? 0) + (this.logicalRefs.get(assetId) ?? 0);
  }

  /** Logical references never own or dispose renderer resources. */
  reconcileOwner(owner, assetIds) {
    const next = new Set(assetIds);
    const previous = this.logicalOwners.get(owner) ?? new Set();
    for (const id of previous) {
      if (next.has(id)) continue;
      const count = this.logicalRefs.get(id) - 1;
      if (count > 0) this.logicalRefs.set(id, count);
      else this.logicalRefs.delete(id);
    }
    for (const id of next) {
      if (!previous.has(id)) this.logicalRefs.set(id, (this.logicalRefs.get(id) ?? 0) + 1);
    }
    if (next.size) this.logicalOwners.set(owner, next);
    else this.logicalOwners.delete(owner);
  }

  releaseOwner(owner) {
    this.reconcileOwner(owner, []);
  }

  /**
   * Register (if new) and increment the reference count for a shared resource.
   */
  acquire(assetId, { resource = null, bytes = 0, dispose = null, pinned = false } = {}) {
    let entry = this.entries.get(assetId);
    if (entry) {
      entry.refCount += 1;
      entry.lastUsedAt = this.now();
      if (pinned) entry.pinned = true;
      return entry.resource;
    }
    const safeBytes = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
    entry = {
      assetId,
      resource,
      bytes: safeBytes,
      dispose: typeof dispose === 'function' ? dispose : (res) => res?.dispose?.(),
      pinned: Boolean(pinned),
      refCount: 1,
      lastUsedAt: this.now(),
    };
    this.entries.set(assetId, entry);
    this.totalBytes += safeBytes;
    return entry.resource;
  }

  /**
   * Decrement the reference count. Does NOT immediately dispose the resource;
   * it becomes eligible for LRU eviction when `refCount === 0 && !pinned`.
   */
  release(assetId) {
    const entry = this.entries.get(assetId);
    if (!entry) return 0;
    entry.refCount = Math.max(0, entry.refCount - 1);
    entry.lastUsedAt = this.now();
    return entry.refCount;
  }

  pin(assetId) {
    const entry = this.entries.get(assetId);
    if (entry) entry.pinned = true;
  }

  unpin(assetId) {
    const entry = this.entries.get(assetId);
    if (entry) entry.pinned = false;
  }

  /**
   * Evict unpinned zero-ref resources (oldest first) until `totalBytes <= targetBytes`
   * (or all eligible entries are evicted when `forceAll = true`).
   */
  evictUnused({ targetBytes = this.maxCacheBytes, forceAll = false } = {}) {
    if (!forceAll && this.totalBytes <= targetBytes) return 0;
    const candidates = [];
    for (const entry of this.entries.values()) {
      if (entry.refCount === 0 && !entry.pinned && !this.logicalRefs.has(entry.assetId)) {
        candidates.push(entry);
      }
    }
    candidates.sort((a, b) => a.lastUsedAt - b.lastUsedAt);

    let evicted = 0;
    for (const entry of candidates) {
      if (!forceAll && this.totalBytes <= targetBytes) break;
      this.entries.delete(entry.assetId);
      this.totalBytes = Math.max(0, this.totalBytes - entry.bytes);
      try {
        entry.dispose?.(entry.resource);
      } catch (error) {
        console.error(`Failed to dispose cached resource ${entry.assetId}.`, error);
      }
      evicted += 1;
    }
    return evicted;
  }

  getStats() {
    let activeRefs = 0;
    let evictableCount = 0;
    let evictableBytes = 0;
    for (const entry of this.entries.values()) {
      activeRefs += entry.refCount;
      if (entry.refCount === 0 && !entry.pinned && !this.logicalRefs.has(entry.assetId)) {
        evictableCount += 1;
        evictableBytes += entry.bytes;
      }
    }
    return {
      entries: this.entries.size,
      logicalAssets: this.logicalRefs.size,
      logicalOwners: this.logicalOwners.size,
      logicalReferences: [...this.logicalRefs.values()].reduce((sum, count) => sum + count, 0),
      activeRefs,
      totalBytes: this.totalBytes,
      evictableCount,
      evictableBytes,
    };
  }

  dispose() {
    for (const entry of this.entries.values()) {
      try {
        entry.dispose?.(entry.resource);
      } catch (error) {
        console.error(`Failed to dispose cached resource ${entry.assetId}.`, error);
      }
    }
    this.entries.clear();
    this.logicalOwners.clear();
    this.logicalRefs.clear();
    this.totalBytes = 0;
  }
}
