import * as THREE from 'three/webgpu';
import {
  Fn, If, float, instanceIndex, ivec2, screenCoordinate, select, smoothstep, sqrt, storage, uint, uniform,
  uniformArray, vec2, vec4,
} from 'three/tsl';
import { TAU } from './OceanFftConstants.js';
import { OCEAN_GEOMETRY_BAND, OCEAN_GEOMETRY_QA_SPACING_METERS } from './OceanGeometrySpectrum.js';
import { oceanEvolvedMode } from './OceanFftEvolutionNodes.js';
import { createOceanFftFusedStage, oceanButterflyPlan } from './OceanFftButterflies.js';
import { createOceanFftTwiddleSampler } from './OceanFftTwiddleNodes.js';
import { createOceanFftWorkgroupAxis } from './OceanFftWorkgroup.js';
import { oceanFftWorkgroupPlan } from './OceanFftWorkgroupPolicy.js';

/**
 * TSL kernels of the GPU FFT (PR I phase I.2), built once per topology. A new
 * spectrum, time or field only changes buffers and uniforms: no recompilation.
 *
 * Conventions are Phase I.1's (OceanFourierReference.js), not Ponlai's:
 *   h(k,t) = h0(k)·e^{−iφ} + conj(h0(−k))·e^{+iφ},  φ = 2π·((cycles·tick) mod 2²²)/2²²
 *   slope   C(k) = i·kx·h − kz·h   →  IFFT = ∂H/∂x + i·∂H/∂z
 *   IFFT    Σ_k C(k)·e^{+ik·x}, unnormalised (no 1/N²), rows (x) then columns (z).
 *
 * The inverse FFT is a radix-2 Stockham autosort, one thread per output element
 * per stage (the scheme of Ponlai OceanFFT.ts, MIT, pinned cca90564), with the
 * twiddle angle reduced to i mod sub so f32 sin/cos stay in [0, 2π).
 * The control uses one dispatch per stage. The optional QA candidate pairs
 * adjacent stages by recomputing their dependencies without workgroup barriers.
 * Both axes use the same plan, leaving the final result in `ping`.
 */

export const OCEAN_FFT_WORKGROUP_SIZE = 64;
/** Alternate field modes are QA probes; production publishes packed slopes and optional breaker fields. */
export const OCEAN_FFT_FIELD = Object.freeze({
  SLOPE: 0, HEIGHT: 1, DISPLACEMENT: 2, GRADIENT_DIAGONAL: 3, GRADIENT_CROSS: 4,
  GEOMETRY_HEIGHT: 5, GEOMETRY_SLOPE: 6,
});

const cmul = (a, b) => vec2(a.x.mul(b.x).sub(a.y.mul(b.y)), a.x.mul(b.y).add(a.y.mul(b.x)));

export function createOceanFftKernels(resources, { fuseButterflies = false, workgroupLocal = false, deviceLimits = null, packRealFields = false } = {}) {
  const { size: N, modes: M, total, log2Size, deltaK, tileSizes } = resources.topology;
  const tick = uniform(0, 'uint').setName('oceanFftTick');
  const fieldMode = uniform(OCEAN_FFT_FIELD.SLOPE).setName('oceanFftField');
  const deltaKs = uniformArray([...deltaK], 'float').setName('oceanFftDeltaK');
  const read = (attribute, type) => storage(attribute, type, total).toReadOnly();
  const write = (attribute, type) => storage(attribute, type, total);
  const compute = (fn, name) => fn().compute(total, [OCEAN_FFT_WORKGROUP_SIZE]).setName(name);

  const h0 = read(resources.h0, 'vec4');
  const cycles = read(resources.cycles, 'float');
  const evolved = write(resources.ping, 'vec2');
  const sharedInput = resources.sharedSpectrum ? read(resources.sharedSpectrum, 'vec2') : null;
  const sharedOutput = resources.sharedSpectrum ? write(resources.sharedSpectrum, 'vec2') : null;
  const sharedEvolution = sharedOutput ? compute(Fn(() => {
    const g = instanceIndex;
    sharedOutput.element(g).assign(oceanEvolvedMode(h0, cycles, tick, g));
  }), 'ocean-fft-shared-evolution') : null;
  const packHeight = packRealFields && resources.breakers && resources.geometryFields?.geometryHeight
    ? uniform(0).setName('oceanFftPackHeight') : null;
  const makeEvolve = (modeField, name, spacing = OCEAN_GEOMETRY_QA_SPACING_METERS, packed = false) => compute(Fn(() => {
    const g = instanceIndex;
    const local = g.mod(M);
    const signed = (index) => float(index.add(N / 2).mod(N)).sub(N / 2);
    const dk = deltaKs.element(g.div(M));
    const kx = signed(local.mod(N)).mul(dk).toVar();
    const kz = signed(local.div(N)).mul(dk).toVar();
    const complex = (sharedInput ? sharedInput.element(g) : oceanEvolvedMode(h0, cycles, tick, g)).toVar();
    const re = complex.x, im = complex.y;
    const slope = vec2(kx.mul(im).add(kz.mul(re)).negate(), kx.mul(re).sub(kz.mul(im)));
    const output = evolved.element(g);
    If(modeField.greaterThan(1.5), () => {
      // Suppress Nyquist lines and DC: the displacement must stay Hermitian.
      const k = sqrt(kx.mul(kx).add(kz.mul(kz)));
      const valid = k.greaterThan(0).and(local.mod(N).notEqual(N / 2)).and(local.div(N).notEqual(N / 2));
      const inverse = select(valid, float(1).div(k.max(1e-8)), float(0));
      const ux = kx.mul(inverse), uz = kz.mul(inverse);
      const displacement = vec2(ux.mul(im).add(uz.mul(re)).negate(), ux.mul(re).sub(uz.mul(im)));
      const xx = kx.mul(ux).negate(), zz = kz.mul(uz).negate(), xz = kx.mul(uz).negate();
      const diagonal = vec2(xx.mul(re).sub(zz.mul(im)), xx.mul(im).add(zz.mul(re)));
      const cross = vec2(re.mul(xz), im.mul(xz));
      if (packed) {
        const cyclesPerInterval = k.mul(spacing / TAU);
        const gain = float(1).sub(smoothstep(OCEAN_GEOMETRY_BAND.full, OCEAN_GEOMETRY_BAND.stop, cyclesPerInterval));
        const height = select(valid, vec2(re, im).mul(gain), vec2(0));
        // IFFT(cross + i * height) stores the two real fields in separate channels.
        output.assign(cross.add(vec2(height.y.negate(), height.x).mul(packHeight)));
      } else If(modeField.greaterThan(4.5), () => {
        const cyclesPerInterval = k.mul(spacing / TAU);
        const gain = float(1).sub(smoothstep(OCEAN_GEOMETRY_BAND.full, OCEAN_GEOMETRY_BAND.stop, cyclesPerInterval));
        const filtered = select(modeField.greaterThan(5.5), slope, vec2(re, im)).mul(gain);
        output.assign(select(valid, filtered, vec2(0)));
      }).Else(() => {
        output.assign(select(modeField.greaterThan(3.5), cross,
          select(modeField.greaterThan(2.5), diagonal, displacement)));
      });
    }).Else(() => {
      output.assign(select(modeField.greaterThan(0.5), vec2(re, im), slope));
    });
  }), name);
  const evolve = makeEvolve(fieldMode, 'ocean-fft-evolve');

  const buffers = [resources.ping, resources.pong];
  const twiddle = createOceanFftTwiddleSampler(resources);
  const stage = (horizontal, s, from, to) => {
    const sub = 1 << s, half = sub >> 1;
    const source = read(buffers[from], 'vec2'), target = write(buffers[to], 'vec2');
    return compute(Fn(() => {
      const g = instanceIndex;
      const local = g.mod(M), base = g.sub(local);
      const x = local.mod(N), z = local.div(N);
      const i = horizontal ? x : z;
      const even = i.div(sub).mul(half).add(i.mod(half));
      const pe = horizontal ? base.add(z.mul(N)).add(even) : base.add(even.mul(N)).add(x);
      const po = pe.add(horizontal ? N / 2 : M / 2);
      target.element(g).assign(source.element(pe).add(cmul(source.element(po), twiddle(i, sub))));
    }), `ocean-fft-${horizontal ? 'row' : 'column'}-${s}`);
  };
  const rows = [], columns = [];
  const localPlan = workgroupLocal ? oceanFftWorkgroupPlan(resources.topology, deviceLimits) : null;
  let from = 0;
  for (const [horizontal, list] of [[true, rows], [false, columns]]) {
    if (localPlan) {
      list.push(createOceanFftWorkgroupAxis({ horizontal, size: N, modes: M, log2Size, twiddle,
        source: read(buffers[from], 'vec2'), target: write(buffers[1 - from], 'vec2') }));
      from = 1 - from;
      continue;
    }
    for (const { first, count } of oceanButterflyPlan(log2Size, fuseButterflies)) {
      list.push(count === 2 ? createOceanFftFusedStage({
        horizontal, first, size: N, modes: M, twiddle,
        source: read(buffers[from], 'vec2'), target: write(buffers[1 - from], 'vec2'), compute,
      }) : stage(horizontal, first, from, 1 - from));
      from = 1 - from;
    }
  }

  // One full-screen quad per cascade layer copies the f32 result into the RG16F target.
  const result = read(resources.ping, 'vec2');
  const makeOutputQuads = (name, channels = value => value) => tileSizes.map((_, cascade) => {
    const material = new THREE.NodeMaterial();
    const pixel = ivec2(screenCoordinate.xy);
    const value = result.element(uint(pixel.y.mul(N).add(pixel.x)).add(cascade * M));
    material.fragmentNode = vec4(channels(value), 0, 1);
    material.name = `ocean-fft-output-${name}-${cascade}`;
    return new THREE.QuadMesh(material);
  });

  const outputQuads = makeOutputQuads('complex');
  const packedFields = packHeight ? {
    enabled: packHeight,
    crossQuads: makeOutputQuads('cross-real', value => vec2(value.x, 0)),
    heightQuads: makeOutputQuads('height-real', value => vec2(value.y, 0)),
  } : null;
  const axes = [...rows, ...columns];
  const transform = [evolve, ...axes];
  const supplemental = resources.breakers ? Object.fromEntries([
    ['displacement', OCEAN_FFT_FIELD.DISPLACEMENT],
    ['gradientDiagonal', OCEAN_FFT_FIELD.GRADIENT_DIAGONAL],
    ['gradientCross', OCEAN_FFT_FIELD.GRADIENT_CROSS],
  ].map(([name, field]) => {
    const packed = Boolean(packedFields && name === 'gradientCross');
    return [name, [makeEvolve(float(field), `ocean-fft-evolve-${name}`,
      packed ? resources.geometrySpacingMeters : OCEAN_GEOMETRY_QA_SPACING_METERS, packed), ...axes]];
  })) : null;
  const geometry = resources.geometryFields ? Object.fromEntries([
    ['geometryHeight', OCEAN_FFT_FIELD.GEOMETRY_HEIGHT], ['geometrySlope', OCEAN_FFT_FIELD.GEOMETRY_SLOPE],
  ].filter(([name]) => resources.geometryFields[name]).map(([name, field]) => [name, [makeEvolve(float(field), `ocean-fft-evolve-${name}`, resources.geometrySpacingMeters), ...rows, ...columns]])) : null;
  return {
    tick, fieldMode, evolve, rows, columns, transform, outputQuads, supplemental, geometry, sharedEvolution,
    dispatchCount: transform.length,
    localPlan, axes, packedFields,
    dispose() {
      sharedEvolution?.dispose();
      for (const kernel of transform) kernel.dispose();
      for (const stages of [...Object.values(supplemental ?? {}), ...Object.values(geometry ?? {})]) stages[0].dispose();
      for (const quad of [...outputQuads, ...(packedFields?.crossQuads ?? []), ...(packedFields?.heightQuads ?? [])]) {
        quad.material.dispose(); // QuadMesh geometry is shared.
      }
    },
  };
}
