import { HalfFloatType, StorageTexture, Vector3, Vector4 } from 'three/webgpu';
import { Fn, If, Loop, dot, float, instanceIndex, int, ivec2, mix, smoothstep, textureLoad, textureStore,
  uniform, uniformArray, vec2, vec3, vec4 } from 'three/tsl';
import { RoomShadowTree } from './RoomShadowTree.js';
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

export function blockerDepth(field, origin, dir, range, plane = vec3(0).toVar()) {
  const boxes = () => nearest(field, origin, dir, field.count, range);
  const depth = float(range).toVar();
  if (field.tree) {
    If(field.tree.end.greaterThan(0), () => {
      const mesh = field.tree.trace(origin, dir, range, boxes, plane);
      const wall = nearest(field, origin, dir, field.walls, range);
      depth.assign(mesh.min(wall));
      If(wall.lessThan(mesh), () => { plane.assign(vec3(0)); });
    }).Else(() => { depth.assign(boxes()); });
  } else depth.assign(boxes());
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
    const plane = vec3(0).toVar();
    const depth = blockerDepth(field, source.xyz, dir, range, plane);
    textureStore(field.shadow, pixel, vec4(depth, plane));
  })().compute(side * side, [64]).setName('held-light-shadow');
}

export class RoomVisibility {
  constructor({ shadowSide, range, bias, emitterRadius, meshShadows, traversalLimit }, source) {
    this.side = shadowSide;
    this.range = range;
    this.bias = bias;
    this.radius = emitterRadius;
    this.shadowOrigin = uniform(new Vector3());
    this.count = uniform(0, 'int');
    this.walls = uniform(0, 'int');
    const bounds = () => uniformArray(Array.from({ length: MAX_BOXES }, () => new Vector4()), 'vec4');
    this.lo = bounds();
    this.hi = bounds();
    this.shadow = new StorageTexture(shadowSide, shadowSide);
    this.shadow.type = HalfFloatType;
    this.shadow.generateMipmaps = false;
    this.tree = meshShadows ? new RoomShadowTree(traversalLimit) : null;
    this.kernel = shadowKernel(this, source);
  }

  install(data, tree) {
    this.tree?.install(tree);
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
    const d = to.sub(this.shadowOrigin).toVar();
    const a = d.abs();
    const p = d.xy.div(a.x.add(a.y).add(a.z).max(EPSILON));
    const uv = d.z.lessThan(0).select(fold(p), p).mul(0.5).add(0.5);
    const pixel = uv.mul(this.side).sub(0.5).toVar();
    const base = pixel.floor();
    const f = pixel.sub(base);
    const distance = d.length().toVar();
    // Reflect the other coordinate across each octahedral seam.
    const tap = (x, y) => {
      const p = base.add(vec2(x, y));
      const outsideX = p.x.lessThan(0).or(p.x.greaterThanEqual(this.side));
      const outsideY = p.y.lessThan(0).or(p.y.greaterThanEqual(this.side));
      const last = this.side - 1;
      const at = vec2(outsideY.select(p.x.negate().add(last), p.x),
        outsideX.select(p.y.negate().add(last), p.y)).clamp(0, last);
      const record = textureLoad(this.shadow, ivec2(at)).toVar();
      const plane = record.yzw;
      const correction = dot(d, plane).sub(distance).clamp(-2 * this.bias, 2 * this.bias);
      const depth = record.x.sub(dot(plane, plane).greaterThan(0).select(correction, 0));
      const spread = distance.sub(depth).max(0).mul(this.radius).div(depth.max(this.radius)).min(this.radius);
      return smoothstep(this.bias * -1, spread.add(this.bias), depth.sub(distance).add(this.bias));
    };
    const filtered = mix(mix(tap(0, 0), tap(1, 0), f.x), mix(tap(0, 1), tap(1, 1), f.x), f.y);
    return this.clearPath(from, to).select(filtered, 0);
  }

  dispose() {
    this.kernel.dispose();
    this.tree?.texture.dispose();
    this.shadow.dispose();
  }
}
