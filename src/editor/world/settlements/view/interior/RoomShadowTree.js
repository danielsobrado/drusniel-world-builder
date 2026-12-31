import { DataArrayTexture, FloatType } from 'three/webgpu';
import { Break, If, Loop, cross, dot, float, int, ivec2, textureLoad, uniform, vec3 } from 'three/tsl';
import { markLightLayers } from './RoomLightPacking.js';
import { TREE_SIDE } from './RoomShadowTreeBake.js';

const ROWS = 16;
const LAYER = TREE_SIDE * ROWS;

export class RoomShadowTree {
  constructor(limit) {
    this.limit = limit;
    this.end = uniform(0, 'int');
    this.data = new Float32Array(TREE_SIDE * TREE_SIDE * 4);
    this.texture = new DataArrayTexture(this.data, TREE_SIDE, ROWS, TREE_SIDE / ROWS);
    this.texture.type = FloatType;
    markLightLayers(this.texture, 1, LAYER);
    this.clear();
  }

  clear() {
    this.end.value = 0;
    this.uploadBytes = 0;
  }

  install(tree) {
    this.clear();
    if (!tree || !(tree instanceof Float32Array) || tree.length > this.data.length
      || tree.length < 20 || tree[3] * 4 !== tree.length) return;
    this.data.set(tree);
    this.end.value = tree.length / 4;
    this.uploadBytes = markLightLayers(this.texture, this.end.value, LAYER);
  }

  read(index) {
    const xy = ivec2(index.mod(int(TREE_SIDE)), index.div(int(TREE_SIDE)).mod(int(ROWS)));
    return textureLoad(this.texture, xy, 0).depth(index.div(int(LAYER))).toVar();
  }

  // Preorder skip links keep per-ray storage independent of the depth of the room BVH.
  trace(origin, ray, range, fallback, plane) {
    const cursor = int(0).toVar();
    const depth = float(range).toVar();
    const sign = ray.sign();
    const inverse = sign.add(sign.abs().oneMinus()).div(ray.abs().max(1e-7)).toVar();
    Loop(this.limit, () => {
      If(cursor.greaterThanEqual(this.end), () => { Break(); });
      const first = this.read(cursor);
      const next = this.read(cursor.add(int(1))).xyz;
      If(first.w.greaterThan(0), () => {
        const a = first.xyz.sub(origin).mul(inverse);
        const b = next.sub(origin).mul(inverse);
        const lo = a.min(b), hi = a.max(b);
        const entry = lo.x.max(lo.y).max(lo.z).max(0);
        const exit = hi.x.min(hi.y).min(hi.z).min(depth);
        cursor.assign(entry.lessThanEqual(exit).select(cursor.add(int(2)), int(first.w)));
      }).Else(() => {
        const edge = this.read(cursor.add(int(2))).xyz;
        const p = cross(ray, edge);
        const det = dot(next, p);
        If(det.abs().greaterThan(1e-8), () => {
          const s = origin.sub(first.xyz);
          const q = cross(s, next);
          const u = dot(s, p).div(det);
          const v = dot(ray, q).div(det);
          const t = dot(edge, q).div(det);
          const inside = u.min(v).greaterThanEqual(0).and(u.add(v).lessThanEqual(1));
          If(inside.and(t.greaterThan(0.0001)).and(t.lessThan(depth)), () => {
            depth.assign(t);
            const n = cross(next, edge);
            // In light space, dot(plane, hit) equals the radial depth of this texel.
            const slope = n.div(det.negate());
            plane.assign(dot(slope, slope).lessThan(64).select(slope, vec3(0)));
          });
        });
        cursor.addAssign(int(3));
      });
    });
    If(cursor.lessThan(this.end), () => {
      depth.assign(depth.min(fallback()));
      plane.assign(vec3(0));
    });
    return depth;
  }
}
