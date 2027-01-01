import { Color, DataTexture, HalfFloatType, LinearFilter, RedFormat, StorageTexture, Vector3 } from 'three/webgpu';
import { Fn, If, Loop, cameraPosition, dot, float, instanceIndex, int, ivec2, mix, positionWorld,
  texture, textureLoad, textureStore, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { submitSynchronousCompute } from '../../render/preparation/SynchronousComputeSubmission.js';
import { packEntranceCells } from './EntranceVolume.js';

function visibilityKernel(input, output, side, count) {
  return Fn(() => {
    const id = int(instanceIndex);
    const x = id.mod(int(side)), y = id.div(int(side * side));
    const z = id.div(int(side)).mod(int(side));
    const row = y.div(int(side)).mul(int(side));
    const local = vec3(x, y.mod(int(side)), z).add(0.5).sub(side / 2);
    const energy = float(0).toVar();
    const falloff = dot(local, local).mul(4 / (side * side)).oneMinus().max(0);
    If(falloff.greaterThan(0), () => {
      const visible = float(1).toVar();
      Loop(side, ({ i }) => {
        const cell = local.mul(float(i).add(1).div(side)).add(side / 2).floor().clamp(0, side - 1);
        const texel = ivec2(int(cell.x.add(cell.z.mul(side))), int(cell.y).add(row));
        visible.assign(visible.min(textureLoad(input, texel).r));
      });
      energy.assign(visible.mul(falloff).mul(falloff));
    });
    textureStore(output, ivec2(x.add(z.mul(int(side))), y), vec4(energy, 0, 0, 1));
  })().compute(side ** 3 * count, [64]).setName('entrance-daylight');
}

export class EntranceLight {
  constructor(sources, settings) {
    this.settings = settings;
    this.sources = sources;
    this.centres = sources.map(({ x, y, z }) => uniform(new Vector3(x, y, z)));
    this.tint = new Color(settings.tint);
    this.sky = uniform(new Color(0));
    const { side } = settings;
    this.output = new StorageTexture(side * side, side * sources.length);
    this.output.type = HalfFloatType;
    this.output.minFilter = this.output.magFilter = LinearFilter;
    this.output.generateMipmaps = false;
  }

  *prepare(grid, props) {
    const { side } = this.settings;
    const cells = new Uint8Array(side ** 3 * this.sources.length);
    yield* packEntranceCells(cells, this.sources, this.settings, grid, props);
    this.input = new DataTexture(cells, side * side, side * this.sources.length, RedFormat);
    this.input.needsUpdate = true;
    this.kernel = visibilityKernel(this.input, this.output, side, this.sources.length);
  }

  submit(renderer) {
    if (!this.kernel) return;
    try {
      submitSynchronousCompute(renderer, this.kernel);
      this.ready = true;
    } catch (error) {
      console.warn('Entrance lighting unavailable', error);
    }
  }

  update(outside) {
    if (!this.ready) return;
    const night = outside?.look?.nightness ?? 0;
    this.sky.value.copy(this.tint).multiplyScalar(this.settings.gain * Math.max(0, 1 - night));
  }

  sample(index, offset) {
    const { side, reach } = this.settings;
    const p = offset.mul(side / (2 * reach)).add((side - 1) / 2).clamp(0, side - 1);
    const slice = p.z.floor();
    const tap = z => texture(this.output, vec2(
      p.x.add(0.5).add(z.mul(side)).div(side * side),
      p.y.add(index * side + 0.5).div(side * this.sources.length),
    )).level(0).r;
    return mix(tap(slice), tap(slice.add(1).min(side - 1)), p.z.sub(slice));
  }

  shade(normal, albedo, wet, view) {
    const { reach, side, samples, haze, anisotropy: g } = this.settings;
    return Fn(() => {
      const n = normal.toVar(), base = albedo.toVar(), film = float(wet).toVar();
      const sum = vec3(0).toVar();
      const ray = positionWorld.sub(cameraPosition);
      const distance = ray.length().max(0.001);
      const dir = ray.div(distance);
      this.centres.forEach((centre, index) => {
        const toLight = centre.sub(positionWorld);
        const d2 = dot(toLight, toLight);
        If(d2.lessThan(reach ** 2), () => {
          const light = toLight.div(d2.max(0.0001).sqrt());
          const energy = this.sample(index, n.mul(reach / side).sub(toLight));
          const cosine = dot(light, n).max(0);
          const reflected = n.mul(dot(n, view).mul(2)).sub(view);
          const sheen = dot(reflected, light).clamp(0, 1).pow(18).mul(film);
          sum.addAssign(base.mul(cosine).add(sheen.mul(cosine)).mul(energy));
        });
        const start = centre.sub(cameraPosition);
        const along = dot(start, dir);
        const chord = along.mul(along).sub(dot(start, start)).add(reach ** 2).max(0).sqrt();
        const lo = along.sub(chord).max(0);
        const span = along.add(chord).min(distance).sub(lo);
        If(span.greaterThan(0), () => {
          const step = span.div(samples);
          const air = float(0).toVar();
          Loop(samples, ({ i }) => {
            const t = float(i).add(0.5).mul(step).add(lo);
            const offset = dir.mul(t).sub(start);
            // Dust throws light onward: bright towards the way out, faint with one's back to it (Henyey-Greenstein).
            const onward = dot(offset, dir).negate().div(offset.length().max(0.001));
            const phase = float(1 - g * g).div(onward.mul(-2 * g).add(1 + g * g).pow(1.5));
            air.addAssign(this.sample(index, offset).mul(phase));
          });
          sum.addAssign(vec3(air.mul(step).mul(haze)));
        });
      });
      return sum.mul(this.sky);
    })();
  }

  dispose() {
    this.kernel?.dispose();
    this.input?.dispose();
    this.output.dispose();
  }
}
