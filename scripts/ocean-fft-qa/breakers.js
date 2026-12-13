import { OceanFftRuntime } from '../../src/editor/water/fft/OceanFftRuntime.js';
import { OceanFftBinding } from '../../src/editor/water/fft/OceanFftSampling.js';
import { resolveOceanBreakers, integrateBreakerFoam, breakerDensity } from '../../src/editor/water/fft/OceanBreakerConfig.js';
import { displacementJacobian } from '../../src/editor/water/fft/OceanDisplacementReference.js';
import { compareField, expectedField, fieldSpectrum, singleModeSpectrum } from './oracle.js';
import { readOutputLayer } from './instrument.js';

const TOLERANCE = 0.003;
const maxError = (actual, expected) => actual.reduce((worst, value, i) => Math.max(worst, Math.abs(value - expected[i])), 0);

export async function breakerHistoryCase(ctx, options = {}) {
  const { renderer } = ctx;
  ctx.runtime.dispose();
  const settings = resolveOceanBreakers({ enabled: true, windDriftFraction: 0 });
  const runtime = new OceanFftRuntime(renderer, { ...options, breakers: settings });
  const size = 16, tileSizes = [16, 8];
  const binding = new OceanFftBinding({ size, tileSizes, breakers: true });
  const spectra = tileSizes.map((tile, layer) => singleModeSpectrum(size, tile, 1, 0,
    { amplitude: layer === 0 ? 0.9 : 0, cycles: 0 }));
  try {
    if (!runtime.configure({ size, tileSizes, spectra })) throw new Error(runtime.reason);
    runtime.prepare(0);
    binding.update(runtime.output);
    const unpublished = binding.breakerAvailable.value === 0;
    await runtime.settled();
    if (!runtime.output?.breakers) throw new Error(runtime.reason ?? 'breaker fields not published');
    binding.update(runtime.output);
    const published = binding.breakerAvailable.value === 1;
    const fields = {};
    for (const name of Object.keys(runtime.resources.breakers.fields)) {
      const expected = expectedField(fieldSpectrum(spectra[0], size, runtime.output.tick, name), size);
      const actual = await readOutputLayer(renderer, runtime, 0, runtime.resources.breakers.fields[name]);
      fields[name] = compareField(actual, expected);
    }
    const diagonal = await readOutputLayer(renderer, runtime, 0, runtime.resources.breakers.fields.gradientDiagonal);
    const cross = await readOutputLayer(renderer, runtime, 0, runtime.resources.breakers.fields.gradientCross);
    const history = (layer) => readOutputLayer(renderer, runtime, layer,
      runtime.resources.breakers.history[runtime.resources.breakers.index]);
    const seed = await history(0);
    const silent = await history(1);
    const expectedSeed = Float32Array.from(seed, (_, i) => {
      const p = i & ~1;
      return breakerDensity(displacementJacobian({ xx: diagonal[p], zz: diagonal[p + 1], xz: cross[p] }, settings.chop), settings);
    });
    const seedError = maxError(seed, expectedSeed);
    const firstTexture = runtime.output.breakers.foam;
    const zero = spectra.map(spectrum => ({ ...spectrum, h0: new Float64Array(spectrum.h0.length) }));
    runtime.setSpectrum(zero);
    const before = ctx.stats.computePipelines + ctx.stats.renderPipelines;
    runtime.prepare(0.25);
    const decayed = await history(0);
    const expectedDecay = Float32Array.from(seed, (value, i) => i % 2 ? 0 : integrateBreakerFoam(value, 0, 0.25, settings));
    const decayError = maxError(decayed, expectedDecay);
    const swapped = firstTexture !== runtime.output.breakers.foam;
    const noNewPipelines = before === ctx.stats.computePipelines + ctx.stats.renderPipelines;
    runtime.prepare(0);
    const reset = await history(0);
    const resetClear = reset.every(value => value === 0);
    const noWork = !runtime.prepare(0);
    binding.update(null);
    const fallback = binding.breakerAvailable.value === 0 && binding.breakers.foam.value === binding.fallback;
    return {
      fields, seedError, decayError, unpublished, published, swapped, noNewPipelines, resetClear, noWork, fallback,
      bytes: runtime.resources.bytes, dispatchUnits: runtime.dispatchUnits,
      pass: Object.values(fields).every(field => field.finite && field.maxError < TOLERANCE)
        && seedError < TOLERANCE && decayError < TOLERANCE && seed.some(value => value > 0.2)
        && silent.every(value => value === 0) && unpublished && published && swapped && noNewPipelines && resetClear && noWork && fallback,
    };
  } finally {
    binding.dispose();
    runtime.dispose();
    ctx.runtime = new OceanFftRuntime(renderer);
  }
}
