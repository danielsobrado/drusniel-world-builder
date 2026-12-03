import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const option = (flag, fallback) => {
  const index = process.argv.indexOf(flag);
  return index < 0 ? fallback : process.argv[index + 1];
};
const url = option('--url', 'http://localhost:5173');
const output = path.resolve(option('--out', 'tmp/construction-perf-acceptance'));
await mkdir(output, { recursive: true });
const common = ['--headed', '--url', url, '--qa', 'construction-ring', '--density', 'standard',
  '--x', '0', '--z', '-100', '--yaw', '180', '--duration', '10', '--warmup', '8',
  '--settle', '--drain-seconds', '20', '--grass-diagnostics'];
const runs = [
  { name: 'baseline-1', extra: [] },
  { name: 'baseline-2', extra: [] },
  { name: 'baseline-3', extra: [] },
  { name: 'cpu-diagnostic', extra: ['--cpu-profile', path.join(output, 'construction.cpuprofile')] },
  { name: 'gpu-diagnostic', extra: ['--gpuTimings', '1'] },
];
const summary = [];
for (const run of runs) {
  const capturePath = path.join(output, `${run.name}.json`);
  const code = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/run-perf-qa.mjs', ...common, ...run.extra, '--out', capturePath],
      { cwd: root, stdio: 'inherit' });
    child.once('error', reject);
    child.once('exit', value => resolve(value ?? 1));
  });
  let report = null;
  try { report = JSON.parse(await readFile(capturePath, 'utf8')); } catch { /* Capture failed before producing evidence. */ }
  const diagnostic = run.extra.length > 0;
  summary.push({ name: run.name, code, diagnostic, capture: report?.capture ?? null,
    summary: report?.summary ?? null, measuredCounters: report?.measuredCounters ?? null });
  await writeFile(path.join(output, 'summary.json'), JSON.stringify(summary, null, 2));
  if (code !== 0 || !report) { process.exitCode = 1; break; }
}
