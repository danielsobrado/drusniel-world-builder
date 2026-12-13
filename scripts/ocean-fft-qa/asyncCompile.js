import { OceanFftRuntime } from '../../src/editor/water/fft/OceanFftRuntime.js';
import { realSpectra, F32_TOLERANCE } from './cases.js';
import { readResult } from './instrument.js';
import { oceanFftComputeNodes } from '../../src/editor/water/fft/OceanFftPrecompile.js';

export async function asyncComputeCompileCase(createRenderer) {
  const { renderer, stats, device } = await createRenderer();
  const size = 128, spectra = realSpectra(size), tileSizes = spectra.map(s => s.tileSizeMeters);
  const variants = [];
  let reference = null;
  try {
    for (const precompile of [false, true]) {
      const runtime = new OceanFftRuntime(renderer, { breakers: { enabled: true }, geometrySpacingMeters: 1 });
      try {
        if (!runtime.configure({ size, tileSizes, spectra })) throw new Error(runtime.reason);
        const before = { sync: stats.syncComputePipelines, async: stats.asyncComputePipelines, submits: stats.submits };
        const started = performance.now();
        const compiled = precompile ? await runtime.precompileCompute() : false;
        const compileMs = performance.now() - started;
        const after = { sync: stats.syncComputePipelines, async: stats.asyncComputePipelines, submits: stats.submits };
        const unpublished = runtime.output === null && runtime.counters.transforms === 0;
        const dispatchStarted = performance.now();
        runtime.prepare(3);
        if (await runtime.settled() !== 'active') throw new Error(runtime.reason);
        await device.queue.onSubmittedWorkDone();
        const firstTransformMs = performance.now() - dispatchStarted;
        const result = await readResult(renderer, runtime);
        let maxError = 0, maxExpected = 0, finite = result.every(Number.isFinite);
        if (!reference) reference = result;
        else for (let i = 0; i < result.length; i++) {
          maxError = Math.max(maxError, Math.abs(result[i] - reference[i]));
          maxExpected = Math.max(maxExpected, Math.abs(reference[i]));
        }
        const syncOnDispatch = stats.syncComputePipelines - after.sync;
        const asyncCreated = after.async - before.async;
        const compileSubmits = after.submits - before.submits;
        variants.push({ precompile, compiled, compileMs, firstTransformMs, unpublished, syncOnDispatch,
          asyncCreated, syncDuringCompile: after.sync - before.sync, compileSubmits,
          nodes: oceanFftComputeNodes(runtime.kernels).length, maxError,
          pass: finite && unpublished && maxError <= F32_TOLERANCE.relative * maxExpected + F32_TOLERANCE.absolute
            && (!precompile || (compiled && asyncCreated > 0 && after.sync === before.sync && syncOnDispatch === 0 && compileSubmits === 0)) });
      } finally { runtime.dispose(); }
    }
    return { variants, errors: stats.errors, pass: variants.every(row => row.pass) && stats.errors.length === 0 };
  } finally { renderer.dispose(); }
}
