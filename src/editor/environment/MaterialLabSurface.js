import { Color } from 'three/webgpu';
import {
  abs, float, mix, normalize, normalLocal, normalView, normalWorld, positionLocal, positionWorld,
  pow, select, texture, transformNormalToView, uniform, vec3,
} from 'three/tsl';
import { GRAPH_OPS, isTextureNode } from './EnvironmentLooks.js';
import { surfaceGraphMath } from './SurfaceGraphMath.js';

const kinds = Object.keys(GRAPH_OPS);

export const DEBUG_MODES = Object.freeze({
  pbr: 0,
  albedo: 1,
  roughness: 2,
  normal: 3,
});

export function materialProgramKey({ instructions, outputs, normalOutput = -1, metalnessOutput = -1 }) {
  return JSON.stringify([
    outputs,
    normalOutput,
    metalnessOutput,
    instructions.map(({ op, args, value }) => [op, args, value?.channel, value?.projection ?? 'planar']),
  ]);
}

function makeSampleNodes(map, tilingUniform, triplanar) {
  if (!triplanar) {
    const xz = texture(map, positionLocal.xz.mul(tilingUniform));
    xz.mergeable = false;
    return [xz];
  }
  const yz = texture(map, positionLocal.yz.mul(tilingUniform));
  const xz = texture(map, positionLocal.xz.mul(tilingUniform));
  const xy = texture(map, positionLocal.xy.mul(tilingUniform));
  yz.mergeable = xz.mergeable = xy.mergeable = false;
  return [yz, xz, xy];
}

function triplanarWeights() {
  const w = pow(abs(normalLocal), vec3(4));
  return w.div(w.x.add(w.y).add(w.z).max(1e-5));
}

function sampleTriplanarRgb(samples) {
  if (samples.length === 1) return samples[0].rgb;
  const w = triplanarWeights();
  return samples[0].rgb.mul(w.x).add(samples[1].rgb.mul(w.y)).add(samples[2].rgb.mul(w.z));
}

function sampleTriplanarChannel(samples, channel) {
  if (samples.length === 1) return samples[0][channel];
  const w = triplanarWeights();
  return samples[0][channel].mul(w.x).add(samples[1][channel].mul(w.y)).add(samples[2][channel].mul(w.z));
}

function sampleNormalPerturbation(samples, strengthUniform) {
  if (samples.length === 1) {
    const n = samples[0].rgb.mul(2).sub(1);
    return vec3(n.x, float(0), n.y).mul(strengthUniform);
  }
  const w = triplanarWeights();
  const nX = samples[0].rgb.mul(2).sub(1);
  const nY = samples[1].rgb.mul(2).sub(1);
  const nZ = samples[2].rgb.mul(2).sub(1);
  return vec3(float(0), nX.y, nX.x).mul(w.x)
    .add(vec3(nY.x, float(0), nY.y).mul(w.y))
    .add(vec3(nZ.x, nZ.y, float(0)).mul(w.z))
    .mul(strengthUniform);
}

/** Use the world graph compiler's ordered operations on an isolated material. */
export function createMaterialLabSurface(program, maps, { debugModeUniform = uniform(0) } = {}) {
  const controls = program.instructions.map(({ op, value }) => {
    const kind = kinds[op];
    if (isTextureNode(kind)) {
      return {
        tiling: uniform(1),
        strength: kind === 'textureNormal' ? uniform(1) : null,
        triplanar: value?.projection === 'triplanar',
        samples: null,
      };
    }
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
        if (control.strength) control.strength.value = value.strength ?? 1;
        if (control.samples) {
          control.samples.forEach(node => { node.value = textures[index]; });
        } else {
          control.samples = makeSampleNodes(textures[index], control.tiling, control.triplanar);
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
      if (kind === 'textureColor') result = sampleTriplanarRgb(control.samples);
      else if (kind === 'textureChannel') result = sampleTriplanarChannel(control.samples, value.channel);
      else if (kind === 'textureNormal') result = sampleNormalPerturbation(control.samples, control.strength);
      else if (control) result = control.color ?? control.number;
      else if (surfaceGraphMath[kind]) result = surfaceGraphMath[kind](...args.map(id => registers[id]));
      else result = inputs[kind] ?? float(0);
      registers.push(vec3(result).clamp(-1e6, 1e6));
    });

    const pbrColor = registers[program.outputs[0]]?.clamp(0, 4) ?? baseColor;
    const pbrRoughness = registers[program.outputs[1]]?.x.clamp(0.04, 1) ?? baseRoughness;
    const pbrNormal = program.normalOutput >= 0
      ? transformNormalToView(normalize(normalLocal.add(registers[program.normalOutput])))
      : null;
    const pbrMetalness = program.metalnessOutput >= 0
      ? registers[program.metalnessOutput].x.clamp(0, 1)
      : null;

    // Debug visualization override (0: PBR, 1: Base color, 2: Roughness, 3: Normals)
    const normalVis = (pbrNormal ?? normalView).mul(0.5).add(0.5).clamp(0, 1);
    const roughVis = vec3(pbrRoughness);
    const debugColor = select(
      debugModeUniform.equal(DEBUG_MODES.albedo),
      pbrColor,
      select(
        debugModeUniform.equal(DEBUG_MODES.roughness),
        roughVis,
        select(debugModeUniform.equal(DEBUG_MODES.normal), normalVis, pbrColor),
      ),
    );
    const isDebug = debugModeUniform.greaterThan(0);
    const finalColor = mix(pbrColor, debugColor, isDebug.toFloat());
    const finalRoughness = mix(pbrRoughness, float(0.95), isDebug.toFloat());

    return {
      color: finalColor,
      roughness: finalRoughness,
      normal: pbrNormal,
      metalness: pbrMetalness,
    };
  }
  return { surface, update };
}
