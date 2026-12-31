import { frame } from '../../../config/FrameArchitecture.js';
import { residentInstanceTarget } from '../lod/SlicedInstanceUploads.js';
import { PerfCounters } from '../../performance/qa/PerfCounters.js';

const BYTES = Float32Array.BYTES_PER_ELEMENT;

/** Snapshot old ranges before ownership changes. Read every source before writing any destination. */
export class MeadowRankTransfers {
  constructor(renderer, streams) {
    this.renderer = renderer;
    this.streams = streams;
    this.sources = new Map();
    this.copies = [];
    this.bytes = 0;
  }

  capture(page) {
    if (page.pending || !page.geometry.instanceCount) return;
    let buffers;
    for (const [tile, slot] of page.slots) {
      if (!tile.prepared || slot.source !== tile.prepared || !slot.count) continue;
      buffers ??= this.streams.map(([name]) =>
        residentInstanceTarget(this.renderer, page.geometry.getAttribute(name))?.buffer);
      if (buffers.some(buffer => !(buffer?.usage & GPUBufferUsage.COPY_SRC))) return;
      this.sources.set(tile, { buffers, ranges: slot.ranges });
    }
  }

  stage(page, tile, range) {
    const old = this.sources.get(tile);
    if (!old || range.count < frame.meadow.transferMinRows) return false;
    const src = old.ranges.find(r => r.offset <= range.offset && r.offset + r.count >= range.offset + range.count);
    if (!src) return false;
    const from = src.start + range.offset - src.offset;
    const targets = this.streams.map(([name]) => residentInstanceTarget(this.renderer, page.geometry.getAttribute(name)));
    if (targets.some(t => !t)) return false;
    const start = this.bytes;
    for (let i = 0; i < targets.length; i++) {
      const stride = this.streams[i][2] * BYTES;
      const { buffer, attribute } = targets[i];
      if (old.buffers[i] === buffer && from === range.start) continue;
      const length = range.count * stride;
      this.copies.push({ src: old.buffers[i], from: from * stride, dst: buffer,
        to: range.start * stride, length, offset: this.bytes, attribute });
      this.bytes += length;
    }
    if (this.bytes === start) PerfCounters.inc('meadowGpuUnmovedRanks', range.count);
    return true;
  }

  commit() {
    if (!this.bytes) return;
    const device = this.renderer.backend.device;
    let scratch;
    try {
      if (this.bytes > Math.min(frame.meadow.transferBytes, device.limits.maxBufferSize)) return this.restore();
      scratch = device.createBuffer({ size: this.bytes, usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
      const encoder = device.createCommandEncoder({ label: 'Resident meadow rank transfers' });
      for (const c of this.copies) encoder.copyBufferToBuffer(c.src, c.from, scratch, c.offset, c.length);
      for (const c of this.copies) encoder.copyBufferToBuffer(scratch, c.offset, c.dst, c.to, c.length);
      device.queue.submit([encoder.finish()]);
      PerfCounters.inc('meadowGpuRankTransferBytes', this.bytes);
    } catch (error) {
      this.restore();
      console.error('Restoring meadow rank transfers from source rows', error);
    } finally { scratch?.destroy(); }
  }

  restore() {
    for (const { attribute, to, length } of this.copies) {
      attribute.addUpdateRange(to / BYTES, length / BYTES);
      attribute.needsUpdate = true;
    }
    PerfCounters.inc('meadowRankTransferFallbackBytes', this.bytes);
  }
}
