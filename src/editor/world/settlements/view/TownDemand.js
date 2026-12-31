import { frame } from '../../../../config/FrameArchitecture.js';

/** Distance to the approach segment in canonical coordinates. Never penalise a close turn. */
export function approachDistance(placement, focus, ahead, distance) {
  if (!ahead) return distance;
  const dx = ahead.x - focus.x, dz = ahead.z - focus.z;
  const lengthSq = dx * dx + dz * dz;
  if (!(lengthSq > 0)) return distance;
  const x = placement.x - focus.x, z = placement.z - focus.z;
  const t = Math.max(0, Math.min(1, (x * dx + z * dz) / lengthSq));
  return Math.hypot(x - t * dx, z - t * dz);
}

export function demandPriority(distance, predicted, inView, nearOut, lead = 0) {
  if (!frame.townPredict) return distance;
  const urgency = Math.min(distance, Math.max(0, predicted + frame.town.approachMargin - lead));
  return inView || predicted <= nearOut ? urgency : urgency + frame.town.outsideViewPenalty;
}

/** A bounded cache of immutable worker output. GPU resources and material owners stay with each pool entry. */
export class GeometryWindow {
  constructor(maxBytes = frame.town.geometryMiB * 1024 ** 2, limit = frame.town.geometryEntries) {
    this.maxBytes = maxBytes;
    this.limit = limit;
    this.entries = new Map();
    this.bytes = 0;
  }

  get(key) {
    const item = this.entries.get(key);
    if (!item) return null;
    this.entries.delete(key);
    this.entries.set(key, item);
    return item.data;
  }

  put(key, data, bytes) {
    if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > this.maxBytes || this.limit < 1) return;
    this.remove(key);
    while (this.entries.size >= this.limit || this.bytes + bytes > this.maxBytes) {
      this.remove(this.entries.keys().next().value);
    }
    this.entries.set(key, { data, bytes });
    this.bytes += bytes;
  }

  remove(key) {
    const old = this.entries.get(key);
    if (old) this.bytes -= old.bytes;
    this.entries.delete(key);
  }

  clear() {
    this.entries.clear();
    this.bytes = 0;
  }
}

/** Measure promotion wait only when a new near tier has finished publication. */
export class StreetWait {
  samples = [];
  p95 = 0;
  record(ms) {
    this.samples.push(ms);
    if (this.samples.length > frame.town.historySize) this.samples.shift();
    const sorted = this.samples.slice().sort((a, b) => a - b);
    this.p95 = sorted[Math.ceil(sorted.length * 0.95) - 1];
  }
}
