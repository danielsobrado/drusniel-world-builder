import { batchBuffers } from './InteriorTransfer.js';

/** Lives for one worker and one immutable prop pack. Never transfer the retained buffers. */
export class RoomBakeCache {
  entries = new Map();
  bytes = 0;

  bake(data, generate) {
    const { building, lighting, recipe, limits, lightOnly, refine } = data;
    const limit = refine ? lighting?.bounce.cacheBytes ?? 0 : 0;
    if ('props' in data || !limit) {
      this.entries.clear();
      this.bytes = 0;
    }
    if (!limit) return generate();
    this.trim(limit);
    const key = JSON.stringify([building, lighting, recipe, limits, lightOnly]);
    const entry = this.entries.get(key);
    if (entry) {
      this.entries.delete(key);
      this.entries.set(key, entry);
      return { ...structuredClone(entry.value), cacheHit: true };
    }
    const value = generate();
    if (!value?.groups) return value;
    const buffers = batchBuffers([...value.groups, ...value.channels]);
    let bytes = key.length * 2;
    for (const buffer of buffers) bytes += buffer.byteLength;
    if (bytes <= limit) {
      this.trim(limit - bytes);
      this.entries.set(key, { bytes, value: structuredClone(value) });
      this.bytes += bytes;
    }
    return value;
  }

  trim(limit) {
    while (this.bytes > limit) {
      const oldest = this.entries.keys().next().value;
      this.bytes -= this.entries.get(oldest).bytes;
      this.entries.delete(oldest);
    }
  }
}
