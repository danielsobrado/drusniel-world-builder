import { OceanFftRuntime } from '../../src/editor/water/fft/OceanFftRuntime.js';
import { candidate128Cases, cascadeIsolationCase, smallGridCases, timeContractCases } from './cases.js';

/** Isolated candidate: same oracle, field modes, readbacks and lifecycle as control. */
export async function fusedButterflyCase(ctx, options = { fuseButterflies: true }) {
  ctx.runtime.dispose();
  const runtime = new OceanFftRuntime(ctx.renderer, options);
  ctx.runtime = runtime;
  try {
    const small = await smallGridCases(ctx);
    const candidate = await candidate128Cases(ctx);
    const time = await timeContractCases(ctx);
    const isolation = await cascadeIsolationCase(ctx);
    const dispatchCount = runtime.kernels.dispatchCount;
    return { small, candidate, time, isolation, dispatchCount,
      pass: [...small, ...candidate].every(row => row.pass) && time.pass && isolation.pass && dispatchCount === (options.workgroupLocal ? 3 : options.fuseButterflies ? 9 : 15) };
  } finally {
    runtime.dispose();
    ctx.runtime = new OceanFftRuntime(ctx.renderer);
  }
}
