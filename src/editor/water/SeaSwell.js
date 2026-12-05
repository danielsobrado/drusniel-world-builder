import { cos, float, sin, vec2 } from 'three/tsl';

/**
 * Open-sea swell (after grass-test's sea waves): five long directional
 * components of a sharpened sine, spread over ~70° with unequal wavelengths so
 * they never settle into regular rows.
 *
 * The sea is planet-sized, so a wave's phase is never computed from canonical
 * coordinates in the shader: at millions of metres float32 steps a quarter
 * metre and the waves would jitter. Each water chunk instead gets its
 * components' phase at the chunk centre, computed here in double precision and
 * wrapped to [0, 2π) (`seaSwellPhaseOrigin`), and the shader only adds the
 * phase across the chunk.
 *
 * Height is in units of the local amplitude; the caller scales it by an
 * envelope that falls to zero in shallow water, so the waterline stays put.
 */

const TAU = Math.PI * 2;
const GRAVITY = 9.81;
/** Slows the swell below true deep-water speed, which reads as frantic at this scale. */
const PHASE_SPEED_SCALE = 0.55;

export const SEA_SWELL_COMPONENTS = Object.freeze([
  // wavelength m, weight, direction x, z, phase
  [42, 0.53, 1, 0.22, 0],
  [26, 0.29, 0.72, -0.69, 1.3],
  [17, 0.1, 0.58, 0.81, 3.1],
  [11, 0.05, 0.97, -0.24, 0.8],
  [7.5, 0.03, 0.26, 0.97, 4.6],
].map(([wavelength, weight, x, z, phase]) => {
  const length = Math.hypot(x, z);
  return Object.freeze({
    wavelength,
    weight,
    x: x / length,
    z: z / length,
    phase,
    waveNumber: TAU / wavelength,
    angularSpeed: Math.sqrt(GRAVITY * TAU / wavelength) * PHASE_SPEED_SCALE,
  });
}));

export const SEA_SWELL_WEIGHT_SUM = SEA_SWELL_COMPONENTS.reduce((sum, wave) => sum + wave.weight, 0);

/**
 * Slow plane waves that keep the swell from tiling. Five fixed sines cross in a
 * regular lattice of peaks, which reads from the air as a grid. Two group waves
 * give every component its own envelope (each peaks in different places, so the
 * mix — and the crossing pattern — changes across the sea), and a warp wave bends
 * each component's crests, varying their spacing and direction by about ±30 %.
 * Precision-safe like the components: their phases ride the same chunk origins.
 */
export const SEA_SWELL_MODULATORS = Object.freeze([
  // wavelength m, direction x, z, angular speed rad/s
  [190, 0.97, 0.26, 0.021],
  [270, 0.3, -0.95, -0.013],
  [110, 0.6, 0.8, 0.017],
].map(([wavelength, x, z, angularSpeed]) => {
  const length = Math.hypot(x, z), waveNumber = TAU / wavelength;
  return Object.freeze({ kx: x / length * waveNumber, kz: z / length * waveNumber, angularSpeed });
}));
export const SEA_SWELL_GROUP_DEPTH = Object.freeze([0.34, 0.24]);
/** Crest bend in radians of each component's phase. */
export const SEA_SWELL_WARP = 1.1;
const GROUP_OFFSETS = [[0, 0], [2.1, 1.3], [4.2, 2.6], [0.9, 3.9], [3.0, 5.2]];
const WARP_OFFSETS = [0, 1.7, 3.4, 5.1, 0.6];

function wrapPhase(value) {
  const wrapped = value % TAU;
  return wrapped < 0 ? wrapped + TAU : wrapped;
}

/** Each component's phase at a canonical point, wrapped, for a chunk's origin uniforms. */
export function seaSwellPhaseOrigin(x, z) {
  return [
    ...SEA_SWELL_COMPONENTS.map((wave) => wrapPhase((x * wave.x + z * wave.z) * wave.waveNumber + wave.phase)),
    ...SEA_SWELL_MODULATORS.map((m) => wrapPhase(x * m.kx + z * m.kz)),
  ];
}

/** Uniforms a chunk needs: one phase per component, then one per modulator. */
export const SEA_SWELL_PHASE_COUNT = SEA_SWELL_COMPONENTS.length + SEA_SWELL_MODULATORS.length;

/** Component `index`'s envelope and phase warp from the modulator phases; `seaSwellModulationNodes` is its twin. */
export function seaSwellModulation(index, [groupA, groupB, warp]) {
  const [a, b] = GROUP_OFFSETS[index];
  const envelope = 1 + SEA_SWELL_GROUP_DEPTH[0] * Math.sin(groupA + a) + SEA_SWELL_GROUP_DEPTH[1] * Math.sin(groupB + b);
  return { envelope, warp: SEA_SWELL_WARP * Math.sin(warp + WARP_OFFSETS[index]) };
}

function seaSwellModulationNodes(index, [groupA, groupB, warp]) {
  const [a, b] = GROUP_OFFSETS[index];
  const envelope = float(1).add(sin(groupA.add(a)).mul(SEA_SWELL_GROUP_DEPTH[0]))
    .add(sin(groupB.add(b)).mul(SEA_SWELL_GROUP_DEPTH[1]));
  return { envelope, warp: sin(warp.add(WARP_OFFSETS[index])).mul(SEA_SWELL_WARP) };
}

/** A sine sharpened toward its crests; zero mean, peak about 1. */
export function seaWaveShape(phase, sharpness) {
  const s = Math.sin(phase);
  return (s + sharpness * (s * s - 0.5)) / (1 + sharpness * 0.5);
}

/**
 * Normalised swell height (about −1..1) at a canonical point and time. The
 * shader's twin, for gameplay that should ride the same waves.
 */
export function sampleSeaSwellCpu(x, z, time, sharpness) {
  const modulators = SEA_SWELL_MODULATORS.map((m) => x * m.kx + z * m.kz + wrapPhase(time * m.angularSpeed));
  let height = 0, weight = 0;
  SEA_SWELL_COMPONENTS.forEach((wave, index) => {
    const { envelope, warp } = seaSwellModulation(index, modulators);
    height += wave.weight * envelope * seaWaveShape(
      (x * wave.x + z * wave.z) * wave.waveNumber + wave.phase + wrapPhase(time * wave.angularSpeed) + warp,
      sharpness,
    );
    weight += wave.weight * envelope;
  });
  // Normalised by the local weight, so the envelopes change the mix, never the crest height.
  return height / weight;
}

/**
 * The swell as TSL nodes.
 *
 * @param {object} options
 * @param {object} options.localXZ vec2 node: metres from the chunk centre, canonical axes
 * @param {Array<object>} options.phaseOrigin one float node per component (seaSwellPhaseOrigin)
 * @param {object} options.time seconds
 * @param {object} options.sharpness float node
 * @returns {{ height: object, slope: object, phases: Array<object> }} normalised height,
 *   its gradient per metre, and each component's phase (precision-safe, for patterns)
 */
export function createSeaSwellNodes({ localXZ, phaseOrigin, time, sharpness }) {
  let height = float(0);
  let slope = vec2(0, 0);
  let weight = float(0);
  const phases = [];
  const norm = sharpness.mul(0.5).add(1);
  const count = SEA_SWELL_COMPONENTS.length;
  // Fixtures that pass only the component origins get an unmodulated (zero-phase) field.
  const modulators = SEA_SWELL_MODULATORS.map((m, index) => (phaseOrigin[count + index] ?? float(0))
    .add(localXZ.x.mul(m.kx)).add(localXZ.y.mul(m.kz)).add(time.mul(m.angularSpeed).mod(TAU)));
  const warpWave = SEA_SWELL_MODULATORS[2];
  const warpCos = WARP_OFFSETS.map((offset) => cos(modulators[2].add(offset)));
  SEA_SWELL_COMPONENTS.forEach((wave, index) => {
    const { envelope, warp } = seaSwellModulationNodes(index, modulators);
    const phase = phaseOrigin[index]
      .add(localXZ.x.mul(wave.x * wave.waveNumber))
      .add(localXZ.y.mul(wave.z * wave.waveNumber))
      .add(time.mul(wave.angularSpeed).mod(TAU))
      .add(warp);
    phases.push(phase);
    const s = sin(phase);
    const c = cos(phase);
    const shape = s.add(sharpness.mul(s.mul(s).sub(0.5))).div(norm);
    const derivative = c.add(sharpness.mul(s.mul(c).mul(2))).div(norm);
    const w = envelope.mul(wave.weight);
    height = height.add(shape.mul(w));
    weight = weight.add(w);
    // The warp bends the phase gradient; the slow envelopes' own gradient is left out.
    const gradient = vec2(wave.x * wave.waveNumber, wave.z * wave.waveNumber)
      .add(vec2(warpWave.kx, warpWave.kz).mul(warpCos[index].mul(SEA_SWELL_WARP)));
    slope = slope.add(gradient.mul(derivative.mul(w)));
  });
  return { height: height.div(weight), slope: slope.div(weight), phases };
}
