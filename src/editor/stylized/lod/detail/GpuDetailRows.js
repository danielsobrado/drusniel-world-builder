import { PerfCounters } from '../../../performance/qa/PerfCounters.js';
import { admitCompute } from '../../../performance/gpu/GpuComputeBudget.js';
import { DetailPage, layoutFor } from './DetailPage.js';
import { detailShader } from './detailShader.js';
import { HYSTERESIS } from './DetailLevelSelector.js';

const pipelines = new WeakMap();
const VIEW_WORDS = 32;
const MIB = 1024 * 1024;

function kernels(device) {
  let state = pipelines.get(device);
  if (state) return state;
  state = { ready: false };
  pipelines.set(device, state);
  const layout = device.createBindGroupLayout({ entries: ['uniform', 'read-only-storage', 'storage']
    .map((type, binding) => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } })) });
  const module = device.createShaderModule({ label: 'Ground detail', code: detailShader });
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
  Promise.all(['classify', 'prefix', 'scatter'].map(entryPoint => device.createComputePipelineAsync({
    label: 'Ground detail ' + entryPoint, layout: pipelineLayout, compute: { module, entryPoint },
  }))).then(stages => Object.assign(state, { layout, stages, ready: true }))
    .catch(error => console.error('GPU detail pipelines unavailable, retaining CPU selection', error));
  return state;
}

export class GpuDetailRows {
  constructor(owner) {
    this.owner = owner;
    this.renderer = owner.view.terrainView.renderer;
    this.pages = new Map();
    this.uniforms = new Float32Array(VIEW_WORDS);
  }

  plan(instances, lens) {
    const { owner, renderer } = this;
    const device = renderer.backend?.device;
    const settings = owner.view.config.enhancements.gpuDetailBudget;
    if (!lens || !device?.createComputePipelineAsync || !renderer.backend.isWebGPUBackend
        || !renderer._attributes?.update || !settings || this.failed) return null;
    try {
      const programs = kernels(device);
      if (!programs.ready) return null;
      const limit = Math.min(device.limits.maxStorageBufferBindingSize, device.limits.maxBufferSize);
      const pages = new Map();
      const capacity = owner.view.maxInstances();
      let bytes = 0;
      for (const [i, rows] of instances.entries()) {
        if (rows.length < settings.minRows || rows.length > capacity) continue;
        const spec = layoutFor(owner, i, rows, owner.view.meshes[i]);
        if (!spec || spec.blocks > device.limits.maxComputeWorkgroupsPerDimension
            || spec.blocks > settings.maxBlocks || spec.words * 4 > limit
            || bytes + spec.words * 8 > settings.maxMiB * MIB) continue;
        bytes += spec.words * 8;
        pages.set(i, spec);
      }
      return pages.size ? { device, programs, pages, bytes, instances } : null;
    } catch (error) { this.fail(error); return null; }
  }

  current() {
    if (!this.pages.size) return true;
    if (this.renderer.backend.device !== this.device) return false;
    for (const page of this.pages.values()) if (!page.current(this.renderer)) return false;
    return true;
  }

  reuse(plan, origin) {
    const anchor = this.owner.view.instanceAnchor;
    const next = anchor.proposed(origin);
    return plan && this.current() && this.device === plan.device && this.instances === plan.instances
      && this.pages.size === plan.pages.size && next.x === anchor.x && next.z === anchor.z
      && [...plan.pages.keys()].every(i => this.pages.has(i));
  }

  run(plan, frustum, origin, lens) {
    const { owner, renderer, uniforms } = this;
    const { device, programs, instances } = plan;
    try {
      if (renderer.backend.device !== device) throw new Error('Detail device changed');
      if (!this.pages.size) {
        this.device = device;
        this.instances = instances;
        this.buffer = device.createBuffer({ size: uniforms.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        for (const [i, spec] of plan.pages) {
          this.pages.set(i, new DetailPage(device, programs.layout, this.buffer, owner, i, instances[i], owner.view.meshes[i], spec));
        }
        for (const page of this.pages.values()) PerfCounters.inc('gpuDetailSourceBytes', page.sourceBytes);
      }
      const anchor = owner.view.instanceAnchor;
      for (const [i, plane] of frustum.planes.entries()) {
        const normal = plane.normal;
        normal.toArray(uniforms, 4*i);
        uniforms[4*i+3] = plane.constant + normal.x * (anchor.x-origin.x) + normal.z * (anchor.z-origin.z);
      }
      uniforms.set([lens.x-anchor.x, lens.y, lens.z-anchor.z, lens.pixels, Number(lens.perspective),
        owner.levels.maxErrorPixels, owner.view.config.enhancements.gpuDetailBudget.marginMeters, HYSTERESIS], 24);
      device.queue.writeBuffer(this.buffer, 0, uniforms);
      const encoder = device.createCommandEncoder({ label: 'Detail visibility' });
      let blocks = 0;
      for (const page of this.pages.values()) blocks += page.blocks;
      admitCompute(renderer, this, 'detail', blocks, true);
      const pass = encoder.beginComputePass();
      for (const [index, stage] of programs.stages.entries()) {
        pass.setPipeline(stage);
        for (const page of this.pages.values()) {
          pass.setBindGroup(0, page.group);
          pass.dispatchWorkgroups(index === 1 ? 1 : page.blocks);
        }
      }
      pass.end();
      for (const page of this.pages.values()) page.copy(renderer, encoder);
      device.queue.submit([encoder.finish()]);
      PerfCounters.inc('gpuDetailDispatches', this.pages.size * programs.stages.length);
      PerfCounters.inc('gpuDetailViewBytes', uniforms.byteLength);
      return true;
    } catch (error) { this.fail(error); return false; }
  }

  fail(error) {
    this.failed = true;
    this.clear();
    PerfCounters.inc('gpuDetailFallbacks');
    console.error('Returning ground detail to CPU selection', error);
  }

  clear() {
    for (const page of this.pages.values()) page.dispose();
    this.pages.clear();
    this.buffer?.destroy();
    this.buffer = this.instances = this.device = null;
  }
}
