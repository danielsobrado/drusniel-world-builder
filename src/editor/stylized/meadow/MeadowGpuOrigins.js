import { PerfCounters } from '../../performance/qa/PerfCounters.js';
import { admitCompute } from '../../performance/gpu/GpuComputeBudget.js';
import { residentInstanceTarget } from '../lod/SlicedInstanceUploads.js';

const devices = new WeakMap();
const WORDS = 8;
const WIDTH = 64;
const shader = /* wgsl */ `
struct Run { start: u32, count: u32, unused: vec2u, tile: vec4f }
@group(0) @binding(0) var<storage, read> runs: array<Run>;
@group(0) @binding(1) var<storage, read_write> outputRows: array<vec4f>;
@compute @workgroup_size(64)
fn expand(@builtin(global_invocation_id) id: vec3u) {
  let run = runs[id.y];
  if (id.x < run.count) { outputRows[run.start + id.x] = run.tile; }
}
`;

function prepare(device) {
  let state = devices.get(device);
  if (state) return state;
  state = {};
  devices.set(device, state);
  const module = device.createShaderModule({ code: shader, label: 'Meadow tile ranges' });
  device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'expand' } })
    .then(pipeline => { state.pipeline = pipeline; })
    .catch(error => console.error('Meadow tile pipeline unavailable', error));
  return state;
}

/** The slot ranges are the CPU recovery record. Only the card needs every repeated origin. */
export class MeadowGpuOrigins {
  current(renderer, page) {
    return this.buffer && renderer?.backend?.device === this.device &&
      renderer.backend.get(page.geometry.getAttribute('instanceTile')).buffer === this.buffer;
  }

  publish(renderer, page, count) {
    const device = renderer?.backend?.device;
    if (!device?.createComputePipelineAsync || !renderer.backend.isWebGPUBackend || this.failed) return false;
    try {
      const target = residentInstanceTarget(renderer, page.geometry.getAttribute('instanceTile'));
      if (!target) return false;
      const { pipeline } = prepare(device);
      if (!pipeline) return false;
      const budget = page.slotCapacity * WORDS;
      let length = 0, max = 0;
      for (const slot of page.slots.values()) for (const range of slot.ranges) {
        length++;
        max = Math.max(max, range.count);
      }
      if (!length || length > budget || length * max > 8 * count || max < WIDTH) return false;
      if (this.device !== device) {
        this.dispose();
        this.device = device;
        this.words = new Uint32Array(budget * WORDS);
        this.floats = new Float32Array(this.words.buffer);
        this.input = device.createBuffer({ size: this.words.byteLength, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.STORAGE });
        this.output = device.createBuffer({ size: target.buffer.size, usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.STORAGE });
        this.group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [
          { binding: 0, resource: { buffer: this.input } }, { binding: 1, resource: { buffer: this.output } },
        ] });
      }
      let offset = 0;
      for (const slot of page.slots.values()) for (const range of slot.ranges) {
        this.words[offset] = range.start;
        this.words[offset+1] = range.count;
        this.floats[offset+4] = slot.renderX;
        this.floats[offset+5] = slot.renderZ;
        this.floats[offset+6] = slot.revealTime ?? -1;
        this.floats[offset+7] = slot.revealRank ?? 16777216;
        offset += WORDS;
      }
      const groups = Math.ceil(max / WIDTH);
      admitCompute(renderer, this, 'meadowOrigins', groups * length, true);
      device.queue.writeBuffer(this.input, 0, this.words, 0, offset);
      const encoder = device.createCommandEncoder({ label: 'Meadow origins' });
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, this.group);
      pass.dispatchWorkgroups(groups, length);
      pass.end();
      encoder.copyBufferToBuffer(this.output, 0, target.buffer, 0, count * 16);
      device.queue.submit([encoder.finish()]);
      this.buffer = target.buffer;
      PerfCounters.inc('meadowGpuRangeBytes', offset * 4);
      PerfCounters.inc('meadowGpuOriginRows', count);
      return true;
    } catch (error) {
      this.failed = true;
      console.error('Using CPU meadow tile ranges', error);
      return false;
    }
  }

  dispose() {
    this.input?.destroy();
    this.output?.destroy();
    this.group = this.input = this.output = this.buffer = this.device = null;
  }
}
