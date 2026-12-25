/**
 * Returns an isolated deep copy of a cacheable CPU-side artefact so downstream
 * mutations cannot alias or corrupt entries stored in the memory cache.
 */
export function cloneForCache(data) {
  if (data === null || typeof data !== 'object') return data;
  return structuredClone(data);
}

/**
 * Byte-budgeted LRU memory cache for decoded CPU-side derived artefacts.
 */
export class MemoryDerivedCache {
  constructor({ maxBytes = 64 * 1024 * 1024 } = {}) {
    if (!Number.isFinite(maxBytes) || maxBytes < 0) {
      throw new Error('MemoryDerivedCache maxBytes must be a non-negative number.');
    }
    this.maxBytes = Math.floor(maxBytes);
    this.entries = new Map();
    this.usedBytes = 0;
    this.evictedCount = 0;
    this.evictedBytes = 0;
  }

  get(keyId) {
    const entry = this.entries.get(keyId);
    if (!entry) return null;
    // Refresh recency via Map insertion order.
    this.entries.delete(keyId);
    this.entries.set(keyId, entry);
    return cloneForCache(entry.value);
  }

  /** The stored copy itself, for a reader that never changes it: nothing writes to it after `put`. */
  peek(keyId) {
    return this.entries.get(keyId)?.value ?? null;
  }

  put(keyId, value, byteLength = 0) {
    const normalizedBytes = Number.isFinite(byteLength) && byteLength > 0
      ? Math.floor(byteLength)
      : 0;
    if (this.maxBytes === 0 || normalizedBytes > this.maxBytes) {
      this.delete(keyId);
      return false;
    }
    const safeCopy = cloneForCache(value);
    const existing = this.entries.get(keyId);
    if (existing) {
      this.usedBytes = Math.max(0, this.usedBytes - existing.byteLength);
      this.entries.delete(keyId);
    }
    this.entries.set(keyId, { value: safeCopy, byteLength: normalizedBytes });
    this.usedBytes += normalizedBytes;
    this.evictToBudget();
    return true;
  }

  delete(keyId) {
    const existing = this.entries.get(keyId);
    if (!existing) return false;
    this.entries.delete(keyId);
    this.usedBytes = Math.max(0, this.usedBytes - existing.byteLength);
    return true;
  }

  clear() {
    this.entries.clear();
    this.usedBytes = 0;
  }

  evictToBudget() {
    while (this.usedBytes > this.maxBytes && this.entries.size > 0) {
      const oldestKey = this.entries.keys().next().value;
      const oldest = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      this.usedBytes = Math.max(0, this.usedBytes - oldest.byteLength);
      this.evictedCount += 1;
      this.evictedBytes += oldest.byteLength;
    }
  }

  getStats() {
    return {
      entries: this.entries.size,
      usedBytes: this.usedBytes,
      maxBytes: this.maxBytes,
      evictedCount: this.evictedCount,
      evictedBytes: this.evictedBytes,
    };
  }
}
