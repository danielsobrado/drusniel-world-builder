import { frame } from '../../../config/FrameArchitecture.js';

/** One layer owns a fixed family of rank-compatible templates. Taking a prefix transfers its buffers. */
export class MeadowRankCache {
  entries = new Map();
  bytes = 0;

  constructor(recycle, limit = frame.meadow.cacheMiB * 1024 ** 2, count = frame.meadow.cacheEntries) {
    Object.assign(this, { recycle, limit, count });
  }

  remove(key) {
    const item = this.entries.get(key);
    if (!item) return null;
    this.entries.delete(key);
    this.bytes -= item.bytes;
    return item.prepared;
  }

  take(key, revision) {
    const prepared = this.remove(key);
    if (prepared?.revision === revision) return prepared;
    if (prepared) this.recycle(prepared.band, prepared.output);
    return null;
  }

  put(key, prepared) {
    const { output, band } = prepared;
    const bytes = output.position.byteLength + output.rotation.byteLength + output.data.byteLength;
    const old = this.remove(key);
    if (old) this.recycle(old.band, old.output);
    if (!bytes || bytes > this.limit || !this.count) return this.recycle(band, output);
    while (this.entries.size >= this.count || this.bytes + bytes > this.limit) {
      const dropped = this.remove(this.entries.keys().next().value);
      this.recycle(dropped.band, dropped.output);
    }
    this.entries.set(key, { prepared, bytes });
    this.bytes += bytes;
  }

  clear() {
    this.entries.clear();
    this.bytes = 0;
  }
}
