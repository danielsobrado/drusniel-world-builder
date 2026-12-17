import { Vector2, Vector3, Vector4 } from 'three/webgpu';
import { uniform } from 'three/tsl';

/** Broad surface colours facing the room, sampled once on publication. */
export class RoomEnvironment {
  floor = uniform(new Vector3());
  walls = uniform(new Vector3());
  ceiling = uniform(new Vector3());
  weight = uniform(0);
  frame = uniform(new Vector4());
  extent = uniform(new Vector2());

  constructor({ samples, gain }) {
    if (!Number.isSafeInteger(samples) || samples < 1 || !(Number.isFinite(gain) && gain >= 0)) {
      throw new Error('Invalid room environment');
    }
    this.samples = samples;
    this.gain = gain;
  }

  update(state, fade) {
    const { shell, cos, sin, building, site } = state.room;
    const x = (shell.x0 + shell.x1) / 2, z = (shell.back + shell.inner) / 2;
    this.frame.value.set(site.paving.position.x + building.x + x * cos + z * sin,
      site.paving.position.z - building.z + x * sin - z * cos, cos, sin);
    this.extent.value.set((shell.x1 - shell.x0) / 2, (shell.inner - shell.back) / 2);
    this.weight.value = fade * this.gain;
    if (this.source?.deref() === state) return;
    this.source = new WeakRef(state);
    const lobes = [this.floor.value, this.walls.value, this.ceiling.value];
    const weights = [0, 0, 0];
    for (const colour of lobes) colour.setScalar(0);
    const sample = (geometry, start, count) => {
      const { color, normal } = geometry.attributes;
      const indices = geometry.index.array;
      const step = Math.max(1, count / this.samples);
      for (let k = step / 2; k < count; k += step) {
        const i = indices[start + Math.floor(k)];
        const y = normal.getY(i);
        const j = y > 0.5 ? 0 : y < -0.5 ? 2 : 1;
        const tint = lobes[j];
        tint.x += color.getX(i) * step;
        tint.y += color.getY(i) * step;
        tint.z += color.getZ(i) * step;
        weights[j] += step;
      }
    };
    if (state.meshes?.length) {
      for (const { geometry } of state.meshes) sample(geometry, 0, geometry.index.count);
    } else {
      for (const { slot, start, count } of state.room.ranges ?? []) sample(state.room.meshes[slot].geometry, start, count);
    }
    for (let i = 0; i < lobes.length; i++) lobes[i].divideScalar(weights[i] || 1);
  }
}
