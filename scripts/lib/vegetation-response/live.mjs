import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { captureVisualSource, visualSourceStayedFixed } from '../world-visual-source.mjs';
import { expandReleaseMatrix } from '../look-release-matrix.mjs';
import { adapterProblem, findAcceptanceMachine } from './machines.mjs';
import { planPerfRuns, planVisualCaptures } from './plan.mjs';
import { summary } from './report.mjs';

/**
 * Live suites: verify both frozen servers, drive the existing runners one child at a time,
 * and stop at the first failure with partial results kept. Headed: long-run queue only.
 */
export async function runLiveSuite(manifest, looks, options, rootUrl) {
  const root = fileURLToPath(rootUrl);
  const machine = findAcceptanceMachine(manifest, options.machine);
  const out = path.resolve(root, options.out);
  await mkdir(path.dirname(out), { recursive: true });
  await mkdir(out); // throws when the batch directory is reused
  const servers = Object.fromEntries(Object.entries({ base: options.base, url: options.url, release: options.release }).filter(([, url]) => url));
  const commands = [], failures = [], captures = [];
  const write = status => writeFile(path.join(out, 'summary.json'), `${JSON.stringify(summary({ suite: options.suite, machine, status, commands, captures, failures }), null, 2)}\n`);
  const run = args => {
    const env = { ...process.env };
    if (machine.browserChannel && !env.QA_BROWSER_CHANNEL) env.QA_BROWSER_CHANNEL = machine.browserChannel;
    const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', env });
    commands.push({ command: ['node', ...args].join(' '), exitCode: result.status });
    return result.status === 0;
  };

  const sources = {};
  for (const [name, url] of Object.entries(servers)) {
    sources[name] = await captureVisualSource(url, root);
    if (!sources[name].sourceSnapshot) failures.push(`${name} (${url}) is not a frozen snapshot server`);
  }
  if (failures.length) { await write('FAILED'); return 'FAILED'; }

  if (options.suite === 'perf') await runPerf(manifest, options, servers, out, run, captures, failures, machine);
  else if (options.suite === 'motion') failures.push('BLOCKED: the deterministic motion clip harness (V09) has not landed');
  else await runVisual(manifest, looks, options, servers, out, run, captures, failures, machine);

  for (const [name, url] of Object.entries(servers)) {
    if (!visualSourceStayedFixed(sources[name], await captureVisualSource(url, root))) failures.push(`${name} source drifted during the batch`);
  }
  const status = failures.length ? 'FAILED' : 'PASS';
  await write(status);
  return status;
}

async function runVisual(manifest, looks, options, servers, out, run, captures, failures, machine) {
  const available = new Set([...looks.shots, ...expandReleaseMatrix(looks.matrix, looks.shots)].map(shot => `${shot.pose}-${shot.weather}-${shot.hour}`));
  const groups = new Map();
  for (const capture of planVisualCaptures(manifest, 'visual', options.arms)) {
    if (!capture.shot.name) { failures.push(`BLOCKED: fixture ${capture.shot.fixture} (${capture.job}) has no capture harness yet`); continue; }
    if (!available.has(capture.shot.name)) { failures.push(`BLOCKED: ${capture.shot.name} (${capture.job}) is not a look shot`); continue; }
    const group = `${capture.arm ?? 'base'}-${capture.server}`;
    if (!groups.has(group)) groups.set(group, { server: capture.server, arm: capture.arm, shots: new Set() });
    groups.get(group).shots.add(capture.shot.name);
  }
  for (const [name, group] of groups) {
    const beforeGroupFailures = failures.length;
    const dir = path.join(out, 'visual', name);
    const args = ['scripts/run-environment-look-qa.mjs', '--url', servers[group.server], '--only', [...group.shots].join(','), '--no-gates', '--out', dir];
    if (group.arm) args.push('--vegetationResponse', group.arm);
    if (!run(args)) { failures.push(`look capture ${name} failed`); return; }
    const report = JSON.parse(await readFile(path.join(dir, 'report.json'), 'utf8'));
    const captured = new Set(report.shots?.map(shot => shot.name));
    const missing = [...group.shots].filter(shot => !captured.has(shot));
    if (missing.length) failures.push(`${name} is missing ${missing.join(', ')}`);
    if ((report.vegetationResponse?.requested ?? null) !== group.arm) failures.push(`${name} ran arm ${report.vegetationResponse?.requested ?? 'config'}`);
    const wrongGpu = adapterProblem(machine, report.adapter);
    if (wrongGpu) failures.push(`${name} ${wrongGpu}`);
    captures.push({ group: name, arm: group.arm, server: group.server, shots: [...group.shots], report: path.relative(out, path.join(dir, 'report.json')) });
    if (failures.length > beforeGroupFailures) return;
  }
}

async function runPerf(manifest, options, servers, out, run, captures, failures, machine) {
  const job = manifest.jobs.find(item => item.suite === 'perf');
  for (const entry of planPerfRuns(manifest, { stage: options.stage, release: options.release })) {
    const url = new URL('/', servers[entry.server]);
    url.searchParams.set('qaEnvironmentLooks', '1');
    if (entry.arm) url.searchParams.set('vegetationResponse', entry.arm);
    const file = path.join(out, entry.file);
    const args = ['scripts/run-perf-qa.mjs', '--headed', '--url', url.href, '--qa', job.qa, '--pose', entry.route.pose,
      '--viewportWidth', String(job.viewport.width), '--viewportHeight', String(job.viewport.height), '--deviceScaleFactor', String(job.viewport.deviceScaleFactor),
      '--warmup', String(job.warmup), '--settle', '--settleTimeout', '120', '--duration', String(job.durationSeconds), '--gpuTimings', '1',
      '--hitchMs', String(job.hitchMs), '--out', file];
    if (entry.route.density) args.splice(6, 0, '--density', entry.route.density);
    if (!run(args)) { failures.push(`perf ${entry.file} failed`); return; }
    const wrongGpu = adapterProblem(machine, JSON.parse(await readFile(file, 'utf8')).adapter);
    if (wrongGpu) { failures.push(`perf ${entry.file} ${wrongGpu}`); return; }
    captures.push({ ...entry, report: entry.file });
  }
}
