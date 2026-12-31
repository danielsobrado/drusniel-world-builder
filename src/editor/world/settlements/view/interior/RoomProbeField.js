import { Data3DTexture, DataUtils, HalfFloatType, LinearFilter, Vector3, Vector4 } from 'three/webgpu';
import { Fn, If, dot, positionLocal, texture3D, uniform, varying, vec2, vec3 } from 'three/tsl';

/** Diffuse skylight return in room space, stored separately from direct light and flame. */
export class RoomProbeField {
  constructor(grid) {
    const [nx, ny, nz] = grid;
    this.data = new Uint16Array(nx * ny * nz * 4);
    this.texture = new Data3DTexture(this.data, nx, ny, nz);
    this.texture.type = HalfFloatType;
    this.texture.minFilter = this.texture.magFilter = LinearFilter;
    this.texture.needsUpdate = true;
    this.frame = uniform(new Vector4());
    this.offset = uniform(new Vector3());
    this.scale = uniform(new Vector3());
    this.enabled = uniform(0);
  }

  install(room, values, floor, height) {
    const { shell, building, cos, sin } = room;
    if (values.length !== this.data.length) throw new Error('Invalid room probe grid');
    this.frame.value.set(building.x, -building.z, cos, sin);
    this.offset.value.set(shell.x0, floor, shell.back);
    this.scale.value.set(1 / (shell.x1 - shell.x0), 1 / height, 1 / (shell.inner - shell.back));
    for (let i = 0; i < values.length; i++) this.data[i] = DataUtils.toHalfFloat(values[i]);
    this.texture.needsUpdate = true;
    this.enabled.value = 1;
  }

  /** Coordinates are settlement-local, independent of the current floating origin. */
  sample(active, position = positionLocal) {
    return varying(Fn(() => {
      const result = vec3(0).toVar();
      If(this.enabled.greaterThan(0).and(active), () => {
        const d = position.xz.sub(this.frame.xy);
        const xyz = vec3(dot(d, this.frame.zw), position.y, dot(d, vec2(this.frame.w, this.frame.z.negate())));
        const p = xyz.sub(this.offset).mul(this.scale);
        If(p.greaterThanEqual(vec3(0)).all().and(p.lessThanEqual(vec3(1)).all()), () => {
          const probe = texture3D(this.texture, p).level(0);
          result.assign(probe.rgb.div(probe.a.max(0.5)));
        });
      });
      return result;
    })());
  }
}
