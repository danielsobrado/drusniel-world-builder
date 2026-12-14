import { PerfCounters } from '../../performance/qa/PerfCounters.js';

const COPY_SRC = 4;
const COPY_DST = 8;

/** One unmapped scratch buffer; reuse is valid only on its original ordered queue. */
export class InstanceStagingBuffer {
  constructor(maxBytes) {
    this.maxBytes = maxBytes;
    this.buffer = null;
    this.device = null;
    this.queue = null;
  }

  acquire(device, bytes) {
    const limit = Math.min(this.maxBytes, device.limits?.maxBufferSize ?? this.maxBytes);
    if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes % 4 !== 0 || bytes > limit) {
      throw new RangeError('Instance staging allocation exceeds its bounds.');
    }
    const queue = device.queue;
    if (device !== this.device || queue !== this.queue) this.clear();
    if (this.buffer && this.buffer.size >= bytes && this.buffer.size <= limit) {
      PerfCounters.inc('scenerySliceScratchReuses');
      return this.buffer;
    }
    const previousSize = this.buffer?.size ?? 0;
    this.clear();
    const capacity = Math.min(Math.floor(limit / 4) * 4, Math.max(bytes, previousSize * 2));
    this.buffer = device.createBuffer({ label: 'Scenery publication staging', size: capacity, usage: COPY_SRC | COPY_DST });
    this.device = device;
    this.queue = queue;
    PerfCounters.inc('scenerySliceScratchAllocations');
    PerfCounters.set('scenerySliceScratchCapacityBytes', capacity);
    return this.buffer;
  }

  clear() {
    const buffer = this.buffer;
    this.buffer = null;
    this.device = null;
    this.queue = null;
    if (!buffer) return;
    try {
      buffer.destroy();
    } finally {
      PerfCounters.inc('scenerySliceScratchRetirements');
      PerfCounters.set('scenerySliceScratchCapacityBytes', 0);
    }
  }
}
