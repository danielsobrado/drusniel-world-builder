import { DataTexture, FloatType, HalfFloatType, LinearFilter, StorageTexture, Vector4 } from 'three/webgpu';
import { Fn, If, Loop, dot, float, instanceIndex, int, ivec2, smoothstep, textureLoad, textureStore,
  uniform, vec2, vec4 } from 'three/tsl';
import { CAPACITY, ROWS } from './RoomWearPlan.js';
import { submitSynchronousCompute } from '../../../../../render/preparation/SynchronousComputeSubmission.js';

function wearKernel({ settings, field, counts, input, output }) {
  const { side, pathWidth, contactRadius, sootWidth } = settings;
  return Fn(() => {
    const id = int(instanceIndex);
    const pixel = ivec2(id.mod(int(side)), id.div(int(side)));
    const uv = vec2(pixel).add(0.5).div(side);
    const p = uv.mul(field.extent.xz).add(field.frame.zw).toVar();
    const read = (i, row) => textureLoad(input, ivec2(i, row)).toVar();
    const wave = vec2(p.y.mul(2.6), p.x.mul(3.1)).add(counts.w.mul(0.021)).sin();
    const worn = p.add(wave.mul(pathWidth * 0.16)).toVar();
    const path = float(0).toVar();
    Loop(int(counts.x), ({ i }) => {
      const line = read(i, 0);
      const a = worn.sub(line.xy), b = line.zw.sub(line.xy);
      const t = dot(a, b).div(dot(b, b).max(0.000001)).clamp(0, 1);
      const d = a.sub(b.mul(t));
      path.assign(path.max(smoothstep(0, pathWidth ** 2, dot(d, d)).oneMinus()));
    });
    const foot = float(0).toVar(), bearing = float(0).toVar(), elevation = float(0).toVar();
    Loop(int(counts.y), ({ i }) => {
      const base = read(i, 1);
      const d = p.sub(base.xy);
      const proximity = smoothstep(0, contactRadius ** 2, dot(d, d)).oneMinus();
      If(base.z.lessThan(0.025), () => {
        foot.assign(foot.max(proximity));
      }).Else(() => {
        If(proximity.greaterThan(bearing), () => {
          bearing.assign(proximity);
          elevation.assign(base.z);
        });
      });
    });
    const soot = float(0).toVar(), sourceY = float(0).toVar();
    Loop(int(counts.z), ({ i }) => {
      const fire = read(i, 2);
      const delta = p.sub(fire.xy);
      const reach = fire.w.mul(sootWidth).add(sootWidth);
      const deposit = smoothstep(0, reach.mul(reach), dot(delta, delta)).oneMinus().mul(fire.w);
      If(deposit.greaterThan(soot), () => {
        sourceY.assign(fire.z);
        soot.assign(deposit);
      });
    });
    const border = uv.min(uv.oneMinus()).mul(field.extent.xz);
    const edge = border.x.min(border.y);
    const corner = smoothstep(0, pathWidth, border.x.max(border.y)).oneMinus();
    const wall = smoothstep(0, pathWidth, edge).oneMinus();
    textureStore(output, pixel, vec4(path, foot, bearing, elevation.mul(bearing)));
    textureStore(output, ivec2(pixel.x.add(int(side)), pixel.y), vec4(soot, sourceY.mul(soot), wall, corner));
  })().compute(side * side, [64]).setName('room-surface-ageing');
}

export class RoomWearField {
  constructor(field, settings) {
    Object.assign(this, { field, settings });
    this.input = new DataTexture(new Float32Array(4 * CAPACITY * ROWS), CAPACITY, ROWS);
    this.input.type = FloatType;
    this.output = new StorageTexture(settings.side * 2, settings.side);
    this.output.type = HalfFloatType;
    this.output.minFilter = this.output.magFilter = LinearFilter;
    this.output.generateMipmaps = false;
    this.counts = uniform(new Vector4(0, 0, 0, 0));
    this.condition = uniform(new Vector4());
    this.ready = uniform(0);
    this.dispatches = 0;
    this.kernel = wearKernel(this);
  }

  clear() {
    this.ready.value = 0;
    this.pending = false;
    this.counts.value.setScalar(0);
  }

  install(data) {
    this.clear();
    if (!data) return;
    const sizes = data.subarray(0, ROWS);
    if (data.length < 8 || !data.every(Number.isFinite)
      || !sizes.every(n => Number.isInteger(n) && n >= 0 && n <= CAPACITY)
      || data.length !== 8 + 4 * (sizes[0] + sizes[1] + sizes[2])) {
      console.warn('Ignoring malformed room ageing data');
      return;
    }
    let at = 8;
    sizes.forEach((size, row) => {
      this.input.image.data.set(data.subarray(at, at + 4 * size), row * CAPACITY * 4);
      at += 4 * size;
    });
    this.counts.value.fromArray(data);
    this.condition.value.fromArray(data, 4);
    this.input.needsUpdate = true;
    this.pending = true;
  }

  update(renderer) {
    if (!this.pending) return;
    this.pending = false;
    try {
      submitSynchronousCompute(renderer, this.kernel);
      this.ready.value = 1;
      this.dispatches++;
    } catch (error) {
      this.clear();
      console.warn('Room ageing unavailable for this room', error);
    }
  }

  dispose() {
    this.kernel.dispose();
    this.input.dispose();
    this.output.dispose();
  }
}
