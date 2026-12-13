const MAX_ENTRIES = 4;

/** World-local completed snapshots; consumers own their GPU publication. */
export class GroundPatchCache {
  constructor() {
    this.entries = new Map();
  }

  key({ revision, resolution, extent, gridX, gridZ }) {
    return JSON.stringify([revision, resolution, extent, gridX, gridZ]);
  }

  get(descriptor) {
    const key = this.key(descriptor);
    const entry = this.entries.get(key);
    if (entry) {
      this.entries.delete(key);
      this.entries.set(key, entry);
    }
    return entry ?? null;
  }

  put(descriptor, snapshot) {
    const existing = this.get(descriptor);
    if (existing) return existing;
    const entry = Object.freeze({ data: snapshot.data, base: snapshot.base });
    this.entries.set(this.key(descriptor), entry);
    if (this.entries.size > MAX_ENTRIES) this.entries.delete(this.entries.keys().next().value);
    return entry;
  }

  clear() { this.entries.clear(); }
}
