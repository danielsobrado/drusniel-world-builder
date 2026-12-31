import { HalfFloatType, StorageTexture, Vector4 } from 'three/webgpu';
import { Fn, If, Loop, float, instanceIndex, int, ivec2, textureLoad, textureStore,
  uniform, uniformArray, vec2, vec3, vec4 } from 'three/tsl';
import { MAX_BOXES } from './RoomVisibilityBake.js';

const EPSILON = 0.00001;

function fold(p) {
  const signs = vec2(p.x.lessThan(0).select(-1, 1), p.y.lessThan(0).select(-1, 1));
  return p.yx.abs().oneMinus().mul(signs);
}

function nearest(field, from, direction, count, limit) {
  const sign = direction.sign();
  const inverse = sign.add(sign.abs().oneMinus()).div(direction.abs().max(EPSILON)).toVar();
  const depth = float(limit).toVar();
  Loop(count, ({ i }) => {
    const a = field.lo.element(i).xyz.sub(from).mul(inverse);
    const b = field.hi.element(i).xyz.sub(from).mul(inverse);
    const enter = a.min(b), exit = a.max(b);
    const near = enter.x.max(enter.y).max(enter.z).max(0);
    const far = exit.x.min(exit.y).min(exit.z);
    If(far.greaterThanEqual(near), () => { depth.assign(depth.min(near)); });
  });
  return depth;
}

function shadowKernel(field, source) {
  const { side, range } = field;
  return Fn(() => {
    const id = int(instanceIndex);
    const pixel = ivec2(id.mod(int(side)), id.div(int(side)));
    const p = vec2(pixel).add(0.5).mul(2 / side).sub(1);
    const z = float(1).sub(p.x.abs()).sub(p.y.abs());
    const dir = vec3(z.lessThan(0).select(fold(p), p), z).normalize();
    const depth = nearest(field, source.xyz, dir, field.count, range);
    textureStore(field.shadow, pixel, vec4(depth, 0, 0, 1));
  })().compute(side * side, [64]).setName('held-light-shadow');
}

export class RoomVisibility {
  constructor({ shadowSide, range, bias }, source) {
    this.side = shadowSide;
    this.range = range;
    this.bias = bias;
    this.count = uniform(0, 'int');
    this.walls = uniform(0, 'int');
    const bounds = () => uniformArray(Array.from({ length: MAX_BOXES }, () => new Vector4()), 'vec4');
    this.lo = bounds();
    this.hi = bounds();
    this.shadow = new StorageTexture(shadowSide, shadowSide);
    this.shadow.type = HalfFloatType;
    this.shadow.generateMipmaps = false;
    this.kernel = shadowKernel(this, source);
  }

  install(data) {
    const [walls, count] = data;
    if (!Number.isInteger(walls) || !Number.isInteger(count) || walls < 0 || walls > count
      || count > MAX_BOXES || data.length !== 2 + 6 * count || !data.every(Number.isFinite)) {
      throw new Error('Invalid room visibility bounds');
    }
    this.count.value = count;
    this.walls.value = walls;
    for (let i = 0, j = 2; i < count; i++, j += 6) {
      this.lo.array[i].set(data[j], data[j + 1], data[j + 2], 0);
      this.hi.array[i].set(data[j + 3], data[j + 4], data[j + 5], 0);
    }
  }

  clearPath(from, to, count = this.walls) {
    const delta = to.sub(from);
    const distance = delta.length().max(EPSILON);
    return nearest(this, from, delta.div(distance), count, distance).add(this.bias).greaterThanEqual(distance);
  }

  visibility(from, to) {
    const d = to.sub(from).toVar();
    const a = d.abs();
    const p = d.xy.div(a.x.add(a.y).add(a.z).max(EPSILON));
    const uv = d.z.lessThan(0).select(fold(p), p).mul(0.5).add(0.5);
    const at = ivec2(uv.mul(this.side).clamp(0, this.side - 1));
    const depth = textureLoad(this.shadow, at).r;
    const distance = d.length();
    const visible = depth.add(this.bias).greaterThanEqual(distance);
    return visible.and(this.clearPath(from, to)).select(1, 0);
  }

  dispose() {
    this.kernel.dispose();
    this.shadow.dispose();
  }
}
