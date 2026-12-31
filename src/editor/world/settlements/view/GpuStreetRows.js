import { streetGridShader } from './streetGridShader.js';
import { AttributeType } from 'three/src/renderers/common/Constants.js';
import { frame } from '../../../../config/FrameArchitecture.js';
import { admitCompute } from '../../../performance/gpu/GpuComputeBudget.js';
import { PerfCounters } from '../../../performance/qa/PerfCounters.js';
import { DEPTH_SLACK, SCREEN_SLACK } from './StreetCoverage.js';
import { streetShader } from './streetShader.js';

const HEADER = 28;
const BOX = 8;
const FACE = 32;
const GRID_GROUP = 8;

export class GpuStreetRows {
  constructor(renderer, coverage) {
    this.renderer = renderer;
    this.faceStart = HEADER + coverage.cover.length;
    this.data = new Float32Array(this.faceStart + FACE * frame.street.maxBlockers);
    this.entries = new Map();
  }

  prepare(device) {
    this.dispose();
    this.device = device;
    this.grid = device.createBuffer({ size: this.data.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const grid = this.grid;
    if (frame.gpuStreetGrid) {
      const raster = device.createShaderModule({ code: streetGridShader, label: 'Street coverage' });
      if (frame.gpuWallClip) {
        device.createComputePipelineAsync({ layout: 'auto', compute: { module: raster, entryPoint: 'clipWalls' } })
          .then(pipeline => {
            if (this.device !== device || this.grid !== grid) return;
            this.clipGroup = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0),
              entries: [{ binding: 0, resource: { buffer: grid } }] });
            this.clipPipeline = pipeline;
          }).catch(error => console.error('Using CPU wall clipping', error));
      }
      device.createComputePipelineAsync({ layout: 'auto', compute: { module: raster, entryPoint: 'raster' } })
        .then(pipeline => {
          if (this.device !== device || this.grid !== grid) return;
          this.rasterGroup = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0),
            entries: [{ binding: 0, resource: { buffer: this.grid } }] });
          this.rasterPipeline = pipeline;
        }).catch(error => console.error('Using CPU street coverage', error));
    }
    const module = device.createShaderModule({ code: streetShader, label: 'Street visibility' });
    device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'filterRows' } })
      .then(pipeline => { if (this.device === device) this.pipeline = pipeline; })
      .catch(error => { if (this.device === device) this.fail(error); });
  }

  beginGrid() {
    this.faces = 0;
    this.raster = Boolean(this.pipeline && this.rasterPipeline && this.device === this.renderer.backend.device);
    return this.raster ? this : null;
  }

  wall(face, matrix, side) {
    if ((face.length !== 9 && face.length !== 12) || this.faces >= frame.street.maxBlockers) return false;
    const at = this.faceStart + this.faces++ * FACE;
    this.data[at] = face.length / 3;
    this.data[at+1] = side;
    this.data.set(face, at+4);
    matrix.toArray(this.data, at+16);
    return true;
  }

  face(screen, count, sign, a, b, c) {
    if (count < 3 || count > 6 || this.faces >= frame.street.maxBlockers) return false;
    if (![a, b, c].every(Number.isFinite)) return false;
    const at = this.faceStart + this.faces * FACE;
    this.data.set([a, b, c, sign * count], at);
    for (let i = 0; i < count * 2; i++) {
      if (!(Math.abs(screen[i]) < 128)) return false;
      this.data[at + 4 + i] = screen[i];
    }
    this.faces++;
    return true;
  }

  entry(group) {
    const { mesh, members, stride } = group;
    const slots = mesh.userData.memberSlots;
    const args = mesh.geometry.indirect;
    const { backend, _attributes } = this.renderer;
    if (!slots || slots > this.device.limits.maxComputeWorkgroupsPerDimension ||
        args?.array.length !== 2 * stride * slots || !mesh.instanceMatrix.isStorageInstancedBufferAttribute) return null;
    _attributes.update(mesh.instanceMatrix, AttributeType.STORAGE);
    _attributes.update(args, AttributeType.INDIRECT);
    const matrix = backend.get(mesh.instanceMatrix).buffer;
    const indirect = backend.get(args).buffer;
    if (![matrix, indirect].every(b => b?.usage & GPUBufferUsage.STORAGE && b.size <= this.device.limits.maxStorageBufferBindingSize)
        || indirect.size !== args.array.byteLength) return null;
    let state = this.entries.get(mesh);
    if (!state) {
      const boxes = this.device.createBuffer({ size: slots * BOX * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      const drop = () => { boxes.destroy(); this.entries.delete(mesh); mesh.removeEventListener('dispose', drop); };
      mesh.addEventListener('dispose', drop);
      state = { boxes, drop, members: -1, data: new Float32Array(slots * BOX) };
      this.entries.set(mesh, state);
    }
    if (state.members !== members.length) {
      state.data.fill(0);
      for (let i = 0; i < Math.min(members.length, slots); i++) {
        const box = members[i].mesh?.geometry.boundingBox;
        if (!box || box.isEmpty()) continue;
        box.min.toArray(state.data, i * BOX);
        state.data[i * BOX + 3] = 1;
        box.max.toArray(state.data, i * BOX + 4);
      }
      this.device.queue.writeBuffer(state.boxes, 0, state.data);
      state.members = members.length;
    }
    if (state.matrix !== matrix || state.indirect !== indirect) {
      state.group = this.device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0),
        entries: [this.grid, state.boxes, matrix, indirect].map((buffer, binding) => ({ binding, resource: { buffer } })) });
      Object.assign(state, { matrix, indirect });
    }
    if (state.offsets !== mesh.geometry.indirectOffset || state.version !== args.version) {
      state.version = args.version;
      state.offsets = mesh.geometry.indirectOffset;
      state.filtered = state.offsets.map(offset => offset + slots * stride * 4);
    }
    return state;
  }

  update(groups, grid, eligible, publish) {
    const device = this.renderer?.backend?.device;
    if (this.failed || !device?.createComputePipelineAsync || !this.renderer._attributes?.update) return false;
    try {
      if (device !== this.device) this.prepare(device);
      if (!this.pipeline) return false;
      const live = [];
      let units = 0;
      for (const group of groups.values()) {
        if (!eligible(group.mesh) || !group.mesh.geometry.indirectOffset.length) continue;
        const state = this.entry(group);
        if (!state) continue;
        live.push({ mesh: group.mesh, state });
        units += group.mesh.userData.memberSlots;
      }
      if (!live.length) return false;
      this.data.set(grid.view.elements);
      this.data.set([grid.scaleX, grid.scaleY, grid.shiftX, grid.shiftY, grid.width, grid.height,
        grid.near + DEPTH_SLACK, frame.street.minRunTriangles * 3, SCREEN_SLACK * 2, DEPTH_SLACK * 2], 16);
      if (!this.raster) this.data.set(grid.cover, HEADER);
      this.data[26] = this.faces;
      this.data[27] = SCREEN_SLACK;
      device.queue.writeBuffer(this.grid, 0, this.data, 0, this.faceStart + this.faces * FACE);
      admitCompute(this.renderer, this, 'street', units, true);
      const encoder = device.createCommandEncoder({ label: 'Street groups' });
      const pass = encoder.beginComputePass();
      if (this.raster) {
        if (this.clipPipeline && this.faces) {
          pass.setPipeline(this.clipPipeline);
          pass.setBindGroup(0, this.clipGroup);
          pass.dispatchWorkgroups(Math.ceil(this.faces / 64));
          PerfCounters.inc('gpuWallClipInputs', this.faces);
        }
        pass.setPipeline(this.rasterPipeline);
        pass.setBindGroup(0, this.rasterGroup);
        pass.dispatchWorkgroups(Math.ceil(grid.width / GRID_GROUP), Math.ceil(grid.height / GRID_GROUP));
        PerfCounters.inc('gpuStreetGridFaces', this.faces);
      }
      pass.setPipeline(this.pipeline);
      for (const { mesh, state } of live) {
        pass.setBindGroup(0, state.group);
        pass.dispatchWorkgroups(mesh.userData.memberSlots);
      }
      pass.end();
      device.queue.submit([encoder.finish()]);
      for (const { mesh, state } of live) publish(mesh, state.filtered);
      PerfCounters.inc('gpuStreetGroups', live.length);
      return true;
    } catch (error) { this.fail(error); return false; }
  }

  fail(error) {
    this.failed = true;
    // The spare records on the card are no longer those of the CPU array.
    for (const { geometry } of this.entries.keys()) geometry.indirect.needsUpdate = true;
    this.dispose();
    PerfCounters.inc('gpuStreetFallbacks');
    console.error('Returning street visibility to CPU', error);
  }

  dispose() {
    for (const state of this.entries.values()) state.drop();
    this.grid?.destroy();
    this.clipGroup = this.clipPipeline = this.rasterGroup = this.rasterPipeline = null;
    this.device = this.grid = this.pipeline = null;
  }
}
