import { OceanFftRuntime } from '../../src/editor/water/fft/OceanFftRuntime.js';
import { OCEAN_FFT_FIELD } from '../../src/editor/water/fft/OceanFftGpuKernels.js';
import { OCEAN_GEOMETRY_FIELD, oceanGeometrySpectrum } from '../../src/editor/water/fft/OceanGeometrySpectrum.js';
import { evolveSpectrum, synthesize2d } from '../../src/editor/water/fft/OceanFourierReference.js';
import { WAVE_REPEAT_PERIOD_SECONDS } from '../../src/editor/water/fft/OceanFftConstants.js';
import { compareField, singleModeSpectrum } from './oracle.js';
import { readOutputLayer } from './instrument.js';

const SPACING = 0.75;
const TOLERANCE = 0.003;

export async function geometryPublicationCase(ctx) {
  const { renderer, stats } = ctx;
  ctx.runtime.dispose();
  const runtime = new OceanFftRuntime(renderer, { geometrySpacingMeters: SPACING });
  const size = 16, tileSizes = [16, 8];
  const spectra = tileSizes.map((tile, layer) => singleModeSpectrum(size, tile, layer === 0 ? 6 : 1, 0));
  const configure = () => runtime.configure({ size, tileSizes, spectra });
  try {
    if (!configure()) throw new Error(runtime.reason);
    runtime.prepare(1);
    const unpublished = runtime.output === null;
    await runtime.settled();
    if (!runtime.output?.geometry) throw new Error(runtime.reason ?? 'geometry not published');
    const before = stats.computePipelines + stats.renderPipelines;
    const fields = [];
    for (const time of [1, 2, 1]) {
      runtime.prepare(time);
      for (const [layer, spectrum] of spectra.entries()) {
        const evolved = evolveSpectrum(spectrum.h0, { cycles: spectrum.cycles, periodSeconds: WAVE_REPEAT_PERIOD_SECONDS },
          size, runtime.output.tickTimeSeconds);
        for (const field of Object.values(OCEAN_GEOMETRY_FIELD)) {
          const expected = synthesize2d(oceanGeometrySpectrum(evolved, size, spectrum.tileSizeMeters, SPACING, field), size);
          const target = runtime.resources.geometryFields[field];
          const actual = await readOutputLayer(renderer, runtime, layer, target);
          fields.push({ time, layer, field, ...compareField(actual, expected),
            published: runtime.output.geometry[field] === target.texture });
        }
      }
    }
    const noNewPipelines = before === stats.computePipelines + stats.renderPipelines;
    const skipped = !runtime.prepare(1);
    const dispatchUnits = runtime.dispatchUnits;
    const bytes = runtime.resources.bytes;
    runtime.setField(OCEAN_FFT_FIELD.HEIGHT);
    runtime.prepare(1);
    const alternateUnpublished = runtime.output.geometry === null;
    runtime.setField(OCEAN_FFT_FIELD.SLOPE);
    runtime.prepare(1);
    const republished = !!runtime.output.geometry;
    const suspended = runtime.suspend() && runtime.output === null;
    if (!configure()) throw new Error(runtime.reason);
    runtime.prepare(2);
    await runtime.settled();
    const recovered = runtime.output?.geometry?.spacingMeters === SPACING;
    return { fields, unpublished, noNewPipelines, skipped, dispatchUnits, bytes, alternateUnpublished,
      republished, suspended, recovered, pass: fields.every(f => f.finite && f.published && f.maxError < TOLERANCE)
        && unpublished && noNewPipelines && skipped && dispatchUnits === 31 && bytes.geometry === 5456
        && alternateUnpublished && republished && suspended && recovered };
  } finally {
    runtime.dispose();
    ctx.runtime = new OceanFftRuntime(renderer);
  }
}
