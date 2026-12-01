import { Color } from 'three/webgpu';
import { float, normalWorld, positionLocal, positionWorld, texture, uniform, vec3 } from 'three/tsl';
import { GRAPH_OPS, isTextureNode } from './EnvironmentLooks.js';
import { surfaceGraphMath } from './SurfaceGraphMath.js';

const kinds = Object.keys(GRAPH_OPS);

export function materialProgramKey({ instructions, outputs }) {
  return JSON.stringify([outputs, instructions.map(({ op, args, value }) => [op, args, value?.channel])]);
}

/** Use the world graph compiler's ordered operations on an isolated material. */
export function createMaterialLabSurface(program, maps) {
  const controls = program.instructions.map(({ op }) => {
    const kind = kinds[op];
    if (isTextureNode(kind)) return { tiling: uniform(1), sample: null };
    if (kind === 'color') return { color: uniform(new Color()) };
    if (kind === 'number') return { number: uniform(0) };
    return null;
  });
  const update = (next, textures) => {
    next.instructions.forEach(({ op, value }, index) => {
      const control = controls[index];
      if (!control) return;
      if (control.tiling) {
        control.tiling.value = value.tiling;
        if (control.sample) control.sample.value = textures[index];
        else {
          control.sample = texture(textures[index], positionLocal.xz.mul(control.tiling));
          control.sample.mergeable = false;
        }
      } else if (op === GRAPH_OPS.color) control.color.value.set(value);
      else control.number.value = value;
    });
  };
  update(program, maps);
  function surface(_channel, baseColor, baseRoughness, { snow, moss, wetness }) {
    const inputs = {
      height: positionWorld.y, slope: normalWorld.y.abs().oneMinus(), snow, moss, wetness,
      baseColor, baseRoughness, palette: baseColor,
    };
    const registers = [];
    program.instructions.forEach(({ op, args, value }, index) => {
      const kind = kinds[op];
      const control = controls[index];
      let result;
      if (kind === 'textureColor') result = control.sample.rgb;
      else if (kind === 'textureChannel') result = control.sample[value.channel];
      else if (control) result = control.color ?? control.number;
      else if (surfaceGraphMath[kind]) result = surfaceGraphMath[kind](...args.map(id => registers[id]));
      else result = inputs[kind] ?? float(0);
      registers.push(vec3(result).clamp(-1e6, 1e6));
    });
    return {
      color: registers[program.outputs[0]]?.clamp(0, 4) ?? baseColor,
      roughness: registers[program.outputs[1]]?.x.clamp(0.04, 1) ?? baseRoughness,
    };
  }
  return { surface, update };
}
