import { OceanFftRuntime } from '../../src/editor/water/fft/OceanFftRuntime.js';
import { OceanGeometryContactSampler } from '../../src/editor/water/fft/OceanGeometryContactSampler.js';
import { positiveMod } from '../../src/editor/water/fft/OceanFftCoordinates.js';
import { OCEAN_FFT_FIELD } from '../../src/editor/water/fft/OceanFftGpuKernels.js';
import { OCEAN_GEOMETRY_FIELD, oceanGeometrySpectrum } from '../../src/editor/water/fft/OceanGeometrySpectrum.js';
import { evolveSpectrum, synthesize2d } from '../../src/editor/water/fft/OceanFourierReference.js';
import { WAVE_REPEAT_PERIOD_SECONDS } from '../../src/editor/water/fft/OceanFftConstants.js';
import { compareField, singleModeSpectrum } from './oracle.js';
import { readOutputLayer } from './instrument.js';

const SPACING = 0.75;
const TOLERANCE = 0.003;

export async function geometryPublicationCase(ctx, options = {}) {
  const { renderer, stats } = ctx;
  ctx.runtime.dispose();
  const runtime = new OceanFftRuntime(renderer, { ...options, geometrySpacingMeters: SPACING, geometryGradient: true });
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
    const fields = [], contactRows = [];
    const contact = new OceanGeometryContactSampler();
    for (const time of [1, 2, 1]) {
      runtime.prepare(time);
      contact.update(runtime.geometrySnapshot);
      const heightLayers = [];
      for (const [layer, spectrum] of spectra.entries()) {
        const evolved = evolveSpectrum(spectrum.h0, { cycles: spectrum.cycles, periodSeconds: WAVE_REPEAT_PERIOD_SECONDS },
          size, runtime.output.tickTimeSeconds);
        for (const field of Object.values(OCEAN_GEOMETRY_FIELD)) {
          const expected = synthesize2d(oceanGeometrySpectrum(evolved, size, spectrum.tileSizeMeters, SPACING, field), size);
          const target = runtime.resources.geometryFields[field];
          const actual = await readOutputLayer(renderer, runtime, layer, target);
          if (field === OCEAN_GEOMETRY_FIELD.HEIGHT) heightLayers.push(actual);
          fields.push({ time, layer, field, ...compareField(actual, expected),
            published: runtime.output.geometry[field] === target.texture });
        }
      }
      for (const [x, z] of [[0, 0], [1.7, -2.3], [15.9, 8.1], [-4_226_431.4, 278_528.6]]) {
        const expected = tileSizes.reduce((sum, tile, c) => sum + sampleLayer(heightLayers[c], size, tile, x, z), 0);
        const actual = contact.sample(x, z);
        contactRows.push({ time, x, z, expected, actual, pass: Math.abs(actual - expected) < TOLERANCE });
      }
    }
    const noNewPipelines = before === stats.computePipelines + stats.renderPipelines;
    const skipped = !runtime.prepare(1);
    const dispatchUnits = runtime.dispatchUnits;
    const expectedUnits = (options.workgroupLocal ? 5 : options.fuseButterflies ? 7 : 11) * 3 + (options.shareEvolution ? 1 : 0);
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
    return { fields, contactRows, unpublished, noNewPipelines, skipped, dispatchUnits, bytes, alternateUnpublished,
      republished, suspended, recovered, pass: fields.every(f => f.finite && f.published && f.maxError < TOLERANCE)
        && contactRows.every(row => row.pass) && unpublished && noNewPipelines && skipped && dispatchUnits === expectedUnits && bytes.geometry === 4096
        && alternateUnpublished && republished && suspended && recovered };
  } finally {
    runtime.dispose();
    ctx.runtime = new OceanFftRuntime(renderer);
  }
}

function sampleLayer(layer, size, tile, x, z) {
  const u = positiveMod(x, tile) / tile * size - 0.5;
  const v = positiveMod(z, tile) / tile * size - 0.5;
  const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
  const at = (col, row) => layer[2 * (positiveMod(row, size) * size + positiveMod(col, size))];
  return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b)
    + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
}
