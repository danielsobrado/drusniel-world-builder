import { OceanFftRuntime } from '../../src/editor/water/fft/OceanFftRuntime.js';
import { readOutputLayer, readResult } from './instrument.js';
import { realSpectra, F32_TOLERANCE, HALF_TOLERANCE } from './cases.js';
import { breakerHistoryCase } from './breakers.js';
import { geometryPublicationCase } from './geometry.js';

function compare(actual, expected, tolerance) {
  let maxError = 0, maxExpected = 0, finite = true;
  if (actual.length !== expected.length) return { pass: false };
  for (let i = 0; i < actual.length; i++) {
    finite &&= Number.isFinite(actual[i]) && Number.isFinite(expected[i]);
    maxError = Math.max(maxError, Math.abs(actual[i] - expected[i]));
    maxExpected = Math.max(maxExpected, Math.abs(expected[i]));
  }
  return { maxError, maxExpected, finite, pass: finite && maxError <= tolerance.relative * maxExpected + tolerance.absolute };
}

async function capture(ctx, options) {
  const { renderer } = ctx;
  const runtime = new OceanFftRuntime(renderer, { ...options, breakers: { enabled: true }, geometrySpacingMeters: 1 });
  try {
    const size = 16, spectra = realSpectra(size);
    if (!runtime.configure({ size, tileSizes: spectra.map(s => s.tileSizeMeters), spectra })) throw new Error(runtime.reason);
    const frames = [];
    for (const [i, time] of [1, 1.125, 1.25, 0.5, 0.625].entries()) {
      runtime.setGeometryDemand(i !== 3);
      if (i === 2) runtime.setSpectrum(realSpectra(size, 4321));
      runtime.prepare(time);
      if (await runtime.settled() !== 'active') throw new Error(runtime.reason);
      const fields = { slope: runtime.resources.output, ...runtime.resources.breakers.fields,
        ...(runtime.output.geometry ? runtime.resources.geometryFields : {}),
        foam: runtime.resources.breakers.history[runtime.resources.breakers.index] };
      const layers = {};
      for (const [name, target] of Object.entries(fields)) {
        layers[name] = [];
        for (let layer = 0; layer < spectra.length; layer++) layers[name].push(await readOutputLayer(renderer, runtime, layer, target));
      }
      frames.push({ result: await readResult(renderer, runtime), layers, dispatchUnits: runtime.dispatchUnits,
        geometry: Boolean(runtime.output.geometry), packed: Boolean(runtime.kernels.packedFields),
        shared: Boolean(runtime.kernels.sharedEvolution), local: Boolean(runtime.kernels.localPlan),
        twiddles: Boolean(runtime.resources.twiddles), dispatchCount: runtime.kernels.dispatchCount });
    }
    return frames;
  } finally { runtime.dispose(); }
}

export async function sharedEvolutionCase(ctx) {
  const breakers = await breakerHistoryCase(ctx, { shareEvolution: true });
  const geometry = await geometryPublicationCase(ctx, { shareEvolution: true, fuseButterflies: true });
  ctx.runtime.dispose();
  try {
    const control = await capture(ctx, {});
    const shared = await capture(ctx, { shareEvolution: true });
    const combined = await capture(ctx, { shareEvolution: true, fuseButterflies: true });
    const all = await capture(ctx, { shareEvolution: true, fuseButterflies: true, precomputeTwiddles: true });
    const local = await capture(ctx, { shareEvolution: true, workgroupLocal: true, precomputeTwiddles: true });
    const packed = await capture(ctx, { packRealFields: true });
    const packedLocal = await capture(ctx, { packRealFields: true, shareEvolution: true, workgroupLocal: true, precomputeTwiddles: true });
    const comparisons = [];
    for (const [variant, frames] of [['shared', shared], ['combined', combined], ['all', all], ['local', local], ['packed', packed], ['packedLocal', packedLocal]]) {
      for (let i = 0; i < frames.length; i++) {
        const { result, layers } = frames[i], expected = control[i];
        comparisons.push({ variant, frame: i, field: 'geometry-demand', pass: frames[i].geometry === expected.geometry });
        comparisons.push({ variant, frame: i, field: 'f32', ...compare(result, expected.result, F32_TOLERANCE) });
        const flags = { shared: variant !== 'packed', local: variant === 'local' || variant === 'packedLocal',
          twiddles: ['all', 'local', 'packedLocal'].includes(variant), packed: ['packed', 'packedLocal'].includes(variant) };
        comparisons.push({ variant, frame: i, field: 'candidate-activation',
          pass: Object.entries(flags).every(([key, enabled]) => frames[i][key] === enabled) });
        comparisons.push({ variant, frame: i, field: 'field-set',
          pass: Object.keys(layers).sort().join(',') === Object.keys(expected.layers).sort().join(',') });
        for (const [name, arrays] of Object.entries(layers)) {
          arrays.forEach((array, layer) => comparisons.push({ variant, frame: i, field: name, layer,
            ...(expected.layers[name]?.[layer] ? compare(array, expected.layers[name][layer], HALF_TOLERANCE) : { pass: false }) }));
        }
      }
    }
    const packing = packed.map((frame, i) => ({
      geometry: frame.geometry, active: frame.packed,
      savedCredits: control[i].dispatchUnits - frame.dispatchUnits,
      pass: frame.packed && control[i].dispatchUnits - frame.dispatchUnits === (frame.geometry ? control[i].dispatchCount : 0),
    }));
    return { breakers, geometry, comparisons, packing,
      pass: breakers.pass && geometry.pass && comparisons.every(row => row.pass) && packing.every(row => row.pass) };
  } finally { ctx.runtime = new OceanFftRuntime(ctx.renderer); }
}
