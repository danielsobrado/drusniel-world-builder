import { RoomProbeField } from './RoomProbeField.js';
import { DataTexture, FloatType, RGBAFormat, Vector4 } from 'three/webgpu';
import { Fn, If, float, ivec2, mix, textureLoad, uniform, varying, vec3, vec4, vertexIndex } from 'three/tsl';

const NONE = new Vector4();

/** One renderer-owned atlas. The draw range selects a contiguous run of local vertices. */
export class RoomLightAtlas {
  constructor(side, grid) {
    this.probes = new RoomProbeField(grid);
    this.side = side;
    this.data = new Float32Array(side * side * 4);
    this.texture = new DataTexture(this.data, side, side, RGBAFormat, FloatType);
    this.texture.needsUpdate = true;
    this.ranges = new WeakMap();
    this.weight = uniform(0);
    this.range = uniform(new Vector4()).onObjectUpdate(({ object }) => this.ranges.get(object) ?? NONE);
    this.clear();
  }

  clear() {
    this.probes.enabled.value = 0;
    this.weight.value = 0;
    this.used = 0;
    this.coloured = 0;
    this.ranges = new WeakMap();
  }

  reserve(mesh, first, count, kind) {
    if (this.used + count > this.side ** 2 || this.ranges.has(mesh)) return false;
    this.ranges.set(mesh, new Vector4(first, first + count, this.used, kind));
    this.used += count;
    return true;
  }

  stage(mesh, start, count, fire, sky, direction) {
    const gloss = direction?.length === count * 4 && this.used + 2 * count <= this.side ** 2;
    let at = this.used * 4;
    if (!this.reserve(mesh, start, count, gloss ? 3 : 1)) return false;
    for (let i = 0; i < count; i++) {
      this.data[at++] = fire[i * 3];
      this.data[at++] = fire[i * 3 + 1];
      this.data[at++] = fire[i * 3 + 2];
      // All 24 bits of the three normalized weights fit in a float mantissa.
      this.data[at++] = sky[i * 4] + 256 * sky[i * 4 + 1] + 65536 * sky[i * 4 + 2];
    }
    if (gloss) {
      this.used += count;
      for (let i = 0; i < direction.length; i += 4) {
        this.data[at++] = (direction[i] - 128) / 127;
        this.data[at++] = (direction[i + 1] - 128) / 127;
        this.data[at++] = (direction[i + 2] - 128) / 127;
        this.data[at++] = direction[i + 3] / 255;
      }
    }
    return true;
  }

  highlight() {
    const { range, side } = this;
    return varying(Fn(() => {
      const index = float(vertexIndex);
      const value = vec4(0).toVar();
      If(range.w.equal(3).and(index.greaterThanEqual(range.x)).and(index.lessThan(range.y)), () => {
        const at = index.sub(range.x).add(range.z).add(range.y.sub(range.x));
        value.assign(textureLoad(this.texture, ivec2(at.mod(side), at.div(side).floor()), 0));
      });
      return value;
    })());
  }

  colour(mesh, arriving, values) {
    let at = this.used * 4;
    if (values.length !== mesh.geometry.attributes.position.count * 3) throw new Error('Mismatched interior light map');
    if (!this.reserve(mesh, 0, values.length / 3, 2)) return;
    this.coloured += values.length / 3;
    this.ranges.set(arriving, this.ranges.get(mesh));
    for (let i = 0; i < values.length; i += 3) {
      this.data[at++] = values[i];
      this.data[at++] = values[i + 1];
      this.data[at++] = values[i + 2];
      this.data[at++] = 0;
    }
  }

  publish() {
    if (this.used) this.texture.needsUpdate = true;
  }

  sample(baseFire, baseSky) {
    const { range, side, weight } = this;
    const result = Fn(() => {
      const value = vec4(0).toVar();
      const index = float(vertexIndex);
      If(index.greaterThanEqual(range.x).and(index.lessThan(range.y)), () => {
        const at = index.sub(range.x).add(range.z);
        value.assign(textureLoad(this.texture, ivec2(at.mod(side), at.div(side).floor()), 0));
      });
      return value;
    })().toVar();
    const active = float(vertexIndex).greaterThanEqual(range.x).and(float(vertexIndex).lessThan(range.y));
    const factor = active.and(range.w.notEqual(2)).select(weight, 0);
    const target = vec3(result.w, result.w.div(256), result.w.div(65536)).floor().mod(256).div(255);
    const sky = vec4(mix(baseSky.rgb, target, factor), baseSky.w);
    return { fire: varying(mix(baseFire, result.rgb, factor)), sky, tint: range.w.equal(2).select(result.rgb, vec3(0)) };
  }

  dispose() {
    this.clear();
    this.texture.dispose();
    this.probes.texture.dispose();
  }
}
