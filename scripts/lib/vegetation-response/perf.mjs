import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { adapterProblem } from './machines.mjs';
import { effectiveArmProblem } from './effective.mjs';
import { planPerfRuns } from './plan.mjs';
import { perfMetrics, scoreRoute } from './score.mjs';

export function perfArgs(job, entry, origin, file) {
  const url = new URL('/', origin);
  const route = entry.route;
  if (!route.qa) url.searchParams.set('qaEnvironmentLooks', '1');
  if (entry.arm) url.searchParams.set('vegetationResponse', entry.arm);
  const location = route.qa ? ['--burg', String(route.burg), '--timeoutMs', String(route.timeoutMs)] : ['--pose', route.pose];
  if (route.density) location.push('--density', route.density);
  return ['scripts/run-perf-qa.mjs', '--headed', '--url', url.href, '--qa', route.qa ?? job.qa, ...location,
    '--viewportWidth', String(job.viewport.width), '--viewportHeight', String(job.viewport.height), '--deviceScaleFactor', String(job.viewport.deviceScaleFactor),
    '--warmup', String(job.warmup), '--settle', '--settleTimeout', '120', '--duration', String(job.durationSeconds), '--gpuTimings', '1',
    '--hitchMs', String(job.hitchMs), '--out', file];
}

export async function runPerf({ manifest, options, servers, out, run, captures, failures, machine, scores, releaseIds }) {
  const job = manifest.jobs.find(item => item.suite === 'perf');
  const limits = manifest.thresholds.performance;
  const entries = planPerfRuns(manifest, { stage: options.stage, release: options.release, extended: true });
  for (const group of Map.groupBy(entries, entry => entry.stage + '/' + entry.route.pose).values()) {
    const samples = [];
    for (const entry of group) {
      const file = path.join(out, entry.file);
      try {
        if (!run(perfArgs(job, entry, servers[entry.server], file))) throw new Error('runner failed');
        const report = JSON.parse(await readFile(file, 'utf8'));
        const problem = adapterProblem(machine, report.adapter) ?? effectiveArmProblem(report.vegetationResponse, entry, releaseIds);
        if (problem) throw new Error(problem);
        if (report.scenario?.id !== (entry.route.qa ?? job.qa)
          || (entry.route.burg && report.scenario.settlementFixture?.burgId !== entry.route.burg)) throw new Error('wrong route');
        const sample = { ...entry, report: entry.file, metrics: perfMetrics(report) };
        samples.push(sample);
        captures.push(sample);
        if (entry.slot !== 'A2' || ![limits.blocks, limits.extendedBlocks].includes(entry.block)) continue;
        const result = scoreRoute(samples, limits);
        scores.push(result);
        if (result.status === 'EXTEND') continue;
        if (result.status !== 'PASS') {
          failures.push(`${result.stage} ${result.pose} timings ${result.status}`);
          return;
        }
        break;
      } catch (error) {
        failures.push(`perf ${entry.file} ${error.message}`);
        return;
      }
    }
  }
}
