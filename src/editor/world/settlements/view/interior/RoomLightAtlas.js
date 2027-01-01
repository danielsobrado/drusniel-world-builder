import { RoomProbeField } from './RoomProbeField.js';
import { LIGHT, TINT, SPLIT, BYTE, HEARTH_BIT, POWER_MASK, writeLightRun, markLightLayers } from './RoomLightPacking.js';
import { SHARE_MAX } from './FireTransfer.js';
import { DataArrayTexture, FloatType, Vector2, Vector4 } from 'three/webgpu';
import { Fn, If, float, ivec2, mix, textureLoad, uniform, varying, vec3, vec4, vertexIndex } from 'three/tsl';

const NONE = new Vector4();

/** One renderer-owned atlas. The draw range selects a contiguous run of local vertices. */
export class RoomLightAtlas {
  constructor(side, grid, rows) {
    this.probes = new RoomProbeField(grid);
    this.side = side;
    this.data = new Float32Array(side * side * 4);
    this.rows = rows;
    this.layerSize = side * rows;
    this.texture = new DataArrayTexture(this.data, side, rows, side / rows);
    this.texture.type = FloatType;
    this.emitters = uniform(new Vector2(1, 1));
    this.uploadBytes = markLightLayers(this.texture, 1, this.layerSize);
    this.weight = uniform(0);
    this.range = uniform(new Vector4()).onObjectUpdate(({ object }) => this.ranges.get(object) ?? NONE);
    this.clear();
  }

  clear() {
    this.transport?.clear();
    this.probes.enabled.value = 0;
    this.emitters.value.set(1, 1);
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

  stage(mesh, start, count, fire, sky, direction, fractions) {
    if (fractions && !(fractions instanceof Uint16Array)) return false;
    if (direction && direction.length !== count * 4) throw new Error('Invalid highlight span');
    const offset = this.used;
    if (fractions && offset + 2 * count > this.side ** 2) return false;
    if (!this.reserve(mesh, start, count, fractions ? SPLIT : LIGHT)) return false;
    if (fractions) this.used += count;
    writeLightRun(this.data, offset, fire, sky, fractions, direction);
    return true;
  }

  setEmitters(hearth, candles) {
    this.emitters.value.set(hearth, candles);
  }

  load(at) {
    const uv = ivec2(at.mod(this.side), at.div(this.side).floor().mod(this.rows));
    return textureLoad(this.texture, uv, 0).depth(at.div(this.layerSize).floor());
  }

  colour(mesh, arriving, values) {
    let at = this.used * 4;
    if (values.length !== mesh.geometry.attributes.position.count * 3) throw new Error('Mismatched interior light map');
    if (!this.reserve(mesh, 0, values.length / 3, TINT)) return;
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
    this.uploadBytes = markLightLayers(this.texture, this.used, this.layerSize);
  }

  sample(baseFire, baseSky) {
    const { range, weight, emitters } = this;
    const index = float(vertexIndex);
    const active = index.greaterThanEqual(range.x).and(index.lessThan(range.y));
    const at = index.sub(range.x).add(range.z);
    const result = Fn(() => {
      const value = vec4(0).toVar();
      If(active, () => { value.assign(this.load(at)); });
      return value;
    })().toVar();
    const split = Fn(() => {
      const value = vec4(0).toVar();
      If(active.and(range.w.equal(SPLIT)), () => {
        value.assign(this.load(at.add(range.y.sub(range.x))));
      });
      return value;
    })().toVar();
    const factor = active.and(range.w.notEqual(TINT)).select(weight, 0);
    const target = vec3(result.w, result.w.div(BYTE), result.w.div(BYTE * BYTE)).floor().mod(BYTE).div(BYTE - 1);
    const sky = vec4(mix(baseSky.rgb, target, factor), baseSky.w);
    const share = split.rgb.div(BYTE).floor().div(SHARE_MAX);
    const gain = range.w.equal(SPLIT).select(mix(vec3(emitters.y), vec3(emitters.x), share), vec3(1));
    const fire = mix(baseFire, result.rgb.mul(gain), factor);
    const strength = split.w.lessThan(0).select(emitters.x, emitters.y).mul(split.w.abs());
    const direction = split.rgb.mod(BYTE).sub(HEARTH_BIT).div(POWER_MASK);
    const highlight = varying(vec4(direction.mul(strength), strength));
    const hearth = range.w.equal(SPLIT).select(share.x, 0).mul(factor);
    return { fire, hearth, sky, tint: range.w.equal(TINT).select(result.rgb, vec3(0)), highlight };
  }

  dispose() {
    this.clear();
    this.transport?.dispose();
    this.texture.dispose();
    this.probes.texture.dispose();
  }
}
