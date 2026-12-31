import { admitCompute } from '../../performance/gpu/GpuComputeBudget.js';
import { PerfCounters } from '../../performance/qa/PerfCounters.js';
import { FOREST_FLOOR_SIZE } from '../forestFloorTexture.js';

const shader = /* wgsl */ `
struct InputTile {
  size: u32,
  extent: u32,
  lighting: u32,
  deposit: f32,
  cells: array<u32>,
}
@group(0) @binding(0) var<storage, read> tile: InputTile;
@group(0) @binding(1) var<storage, read_write> floorPixels: array<u32>;

fn sampleCell(x: u32, z: u32) -> vec2f {
  let word = tile.cells[2u * (z * tile.size + x) + 1u];
  return vec2f(f32((word >> 8u) & 255u), f32((word >> 16u) & 255u));
}

@compute @workgroup_size(8,8)
fn paint(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(tile.extent))) { return; }
  let pos = vec2f(id.xy) * f32(tile.size - 1u) / f32(tile.extent - 1u);
  let a = vec2u(pos);
  let b = min(a + vec2u(1u), vec2u(tile.size - 1u));
  let t = fract(pos);
  let value = mix(mix(sampleCell(a.x,a.y), sampleCell(b.x,a.y), t.x),
                  mix(sampleCell(a.x,b.y), sampleCell(b.x,b.y), t.x), t.y);
  let i = id.y * tile.extent + id.x;
  let old = floorPixels[i];
  let sky = select(old >> 24u, u32(value.x + 0.5), tile.lighting != 0u);
  let litter = max((old >> 16u) & 255u, u32(value.y * tile.deposit + 0.5));
  floorPixels[i] = (old & 65535u) | (litter << 16u) | (sky << 24u);
}
`;

/** Reuse scratch in queue order. The worker's ecological field remains available for placement. */
export class ForestGpuPaint {
  constructor(renderer, settings) {
    this.renderer = renderer;
    this.settings = settings;
  }

  prepare(device) {
    this.dispose();
    this.device = device;
    const module = device.createShaderModule({ label: 'Forest floor composition', code: shader });
    device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'paint' } })
      .then(pipeline => { if (device === this.device) this.pipeline = pipeline; })
      .catch(error => { if (device === this.device) this.fail(error); });
  }

  paint(slot, tile) {
    const { renderer, settings } = this;
    const backend = renderer?.backend, device = backend?.device;
    const size = slot.forestFloorSize;
    if (this.failed || !tile || !backend?.isWebGPUBackend || !device?.createComputePipelineAsync ||
        size !== FOREST_FLOOR_SIZE || size % 64 || tile.size !== settings.size ||
        (!settings.lighting && !settings.substrate?.enabled)) return false;
    try {
      if (device !== this.device) this.prepare(device);
      if (!this.pipeline) return false;
      renderer.initTexture(slot.forestFloorTexture);
      const texture = backend.get(slot.forestFloorTexture).texture;
      if (!texture || texture.format !== 'rgba8unorm' || texture.width !== size || texture.height !== size
          || !(texture.usage & GPUTextureUsage.COPY_DST)) return false;
      if (!this.group) {
        this.input = device.createBuffer({ size: 16 + tile.data.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        this.pixels = device.createBuffer({ size: size * size * 4,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
        this.group = device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0), entries: [
          { binding: 0, resource: { buffer: this.input } }, { binding: 1, resource: { buffer: this.pixels } },
        ] });
      }
      const header = new Uint32Array([tile.size, size, Number(Boolean(settings.lighting)), 0]);
      new Float32Array(header.buffer)[3] = settings.substrate?.enabled ? settings.substrate.deposit : 0;
      device.queue.writeBuffer(this.input, 0, header);
      device.queue.writeBuffer(this.input, 16, tile.data);
      device.queue.writeBuffer(this.pixels, 0, slot.forestFloorPixels);
      const encoder = device.createCommandEncoder({ label: 'Forest substrate and sky' });
      admitCompute(renderer, this, 'forestPaint', size * size / 64, true);
      const pass = encoder.beginComputePass();
      pass.setPipeline(this.pipeline);
      pass.setBindGroup(0, this.group);
      pass.dispatchWorkgroups(size / 8, size / 8);
      pass.end();
      encoder.copyBufferToTexture({ buffer: this.pixels, bytesPerRow: size * 4 }, { texture }, [size, size, 1]);
      device.queue.submit([encoder.finish()]);
      this.targets.set(slot, { texture, version: slot.forestFloorTexture.version });
      PerfCounters.inc('forestGpuPaintBytes', 16 + tile.data.byteLength + slot.forestFloorPixels.byteLength);
      return true;
    } catch (error) { this.fail(error); return false; }
  }

  targets = new WeakMap();

  current(slot) {
    const target = this.targets.get(slot);
    return !target || (this.device === this.renderer.backend.device && target.version === slot.forestFloorTexture.version &&
      target.texture === this.renderer.backend.get(slot.forestFloorTexture).texture);
  }

  fail(error) {
    this.failed = true;
    this.dispose();
    console.error('Using worker forest fields with CPU paint', error);
  }

  dispose() {
    this.input?.destroy();
    this.pixels?.destroy();
    this.group = this.device = this.input = this.pixels = this.pipeline = null;
  }
}
