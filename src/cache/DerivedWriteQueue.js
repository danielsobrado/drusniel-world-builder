/** An idle turn is wanted, not required: a busy page still writes this often. */
const IDLE_TIMEOUT_MS = 500;

/** Encoding runs on the main thread, so during play a queued write waits for a quiet moment. */
export function scheduleWhenIdle(callback) {
  if (typeof globalThis.requestIdleCallback === 'function') {
    globalThis.requestIdleCallback(callback, { timeout: IDLE_TIMEOUT_MS });
  } else {
    setTimeout(callback, 0);
  }
}

/**
 * Writes refused while every slot was taken, oldest first, limited by bytes.
 * Each entry's `result` settles once: with its write's outcome, or false when the
 * entry is replaced, dropped or cleared.
 */
export class DerivedWriteQueue {
  constructor({ maxBytes = 0, onDrop = null } = {}) {
    if (!Number.isFinite(maxBytes) || maxBytes < 0) {
      throw new Error('DerivedWriteQueue maxBytes must be a non-negative number.');
    }
    this.maxBytes = Math.floor(maxBytes);
    this.onDrop = onDrop;
    this.entries = new Map();
    this.usedBytes = 0;
  }

  get size() {
    return this.entries.size;
  }

  has(keyId) {
    return this.entries.has(keyId);
  }

  /** A size that is unknown cannot be held to the limit, so such a value never fits. */
  fits(byteLength) {
    return Number.isFinite(byteLength) && byteLength > 0 && byteLength <= this.maxBytes;
  }

  /** The caller checks `fits` first, and hands over a value that nothing else changes. */
  push({ key, value, codec, options, byteLength }) {
    this.discard(key.id);
    const entry = { key, value, codec, options, byteLength };
    entry.result = new Promise((resolve) => { entry.settle = resolve; });
    this.entries.set(key.id, entry);
    this.usedBytes += byteLength;
    while (this.usedBytes > this.maxBytes) {
      const oldest = this.shift();
      oldest.settle(false);
      this.onDrop?.(oldest);
    }
    return entry.result;
  }

  shift() {
    const oldest = this.entries.values().next().value;
    if (!oldest) return null;
    this.remove(oldest);
    return oldest;
  }

  /** Forgets a value that a newer one replaces. */
  discard(keyId) {
    const entry = this.entries.get(keyId);
    if (!entry) return;
    this.remove(entry);
    entry.settle(false);
  }

  remove(entry) {
    this.entries.delete(entry.key.id);
    this.usedBytes -= entry.byteLength;
  }

  results() {
    return Array.from(this.entries.values(), (entry) => entry.result);
  }

  clear() {
    for (const entry of this.entries.values()) entry.settle(false);
    this.entries.clear();
    this.usedBytes = 0;
  }

  getStats() {
    return { entries: this.entries.size, usedBytes: this.usedBytes, maxBytes: this.maxBytes };
  }
}
