import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { captureVisualSource, visualSourceStayedFixed } from '../world-visual-source.mjs';
import { expandReleaseMatrix } from '../look-release-matrix.mjs';
import { adapterProblem, findAcceptanceMachine } from './machines.mjs';
import { runPerf } from './perf.mjs';
import { runMotion } from './motion.mjs';
import { effectiveArmProblem } from './effective.mjs';
import { planVisualCaptures } from './plan.mjs';
import { summary } from './report.mjs';
import { runFixtureCaptures } from './fixtureLive.mjs';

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
  const commands = [], failures = [], captures = [], scores = [], snapshots = {};
  const write = status => writeFile(path.join(out, 'summary.json'), `${JSON.stringify({ ...summary({ suite: options.suite, machine, status, commands, captures, failures }), snapshots, scores }, null, 2)}\n`);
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
    const { sourceSha, sourceSnapshot } = sources[name];
    snapshots[name] = { sourceSha, sha256: sourceSnapshot?.sha256, releaseIds: sourceSnapshot?.vegetationReleaseIds };
    if (!sources[name].sourceSnapshot) failures.push(`${name} (${url}) is not a frozen snapshot server`);
  }
  const releaseIds = snapshots.release?.releaseIds ?? [];
  if (servers.release && (!releaseIds.length || snapshots.release.sourceSha !== snapshots.url.sourceSha)) {
    failures.push('release needs a matching candidate revision and explicit frozen release effects');
  }
  if (failures.length) { await write('FAILED'); return 'FAILED'; }

  try {
    if (options.suite === 'perf') await runPerf({ manifest, options, servers, out, run, captures, failures, machine, scores, releaseIds });
    else if (options.suite === 'motion') await runMotion({ manifest, options, servers, out, run, captures, failures, machine, scores });
    else await runVisual(manifest, looks, options, servers, out, run, captures, failures, machine, scores);

    for (const [name, url] of Object.entries(servers)) {
      if (!visualSourceStayedFixed(sources[name], await captureVisualSource(url, root))) failures.push(`${name} source drifted during the batch`);
    }
  } catch (error) {
    failures.push(error.message);
  }
  const status = failures.length ? 'FAILED' : 'PASS';
  await write(status);
  return status;
}

async function runVisual(manifest, looks, options, servers, out, run, captures, failures, machine, scores) {
  const available = new Set([...looks.shots, ...expandReleaseMatrix(looks.matrix, looks.shots)].map(shot => `${shot.pose}-${shot.weather}-${shot.hour}`));
  const groups = new Map();
  const fixtures = [];
  for (const capture of planVisualCaptures(manifest, 'visual', options.arms)) {
    // The occlusion/visibility fixture has its own driver (run-vegetation-fixture-qa.mjs).
    if (capture.shot.fixture) { fixtures.push(capture); continue; }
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
    if (!report.passed || report.pageRestarts !== 0) failures.push(`${name} failed look gates or restarted`);
    const captured = new Set(report.shots?.filter(shot => shot.passed && shot.metrics).map(shot => shot.name));
    const missing = [...group.shots].filter(shot => !captured.has(shot));
    if (missing.length) failures.push(`${name} is missing ${missing.join(', ')}`);
    for (const shot of report.shots ?? []) {
      const selection = effectiveArmProblem(group.arm ? shot.vegetationResponse : report.vegetationResponse, group);
      if (selection) { failures.push(`${name} ${shot.name} ${selection}`); break; }
    }
    const wrongGpu = adapterProblem(machine, report.adapter);
    if (wrongGpu) failures.push(`${name} ${wrongGpu}`);
    captures.push({ group: name, arm: group.arm, server: group.server, shots: [...group.shots], report: path.relative(out, path.join(dir, 'report.json')) });
    // A BASE shot the older revision cannot load (a world it predates) fails only the control:
    // the candidate's off/arm groups still run, and the failure stays in the summary.
    if (failures.length > beforeGroupFailures && group.server !== 'base') return;
  }
  const beforeFixtures = failures.length;
  await runFixtureCaptures({ captures: fixtures, manifest, servers, out, run, failures, machine, scores });
  if (failures.length === beforeFixtures) {
    for (const group of new Set(fixtures.map(capture => `${capture.arm ?? 'base'}-${capture.server}`))) {
      captures.push({ group: `fixture-${group}`, report: path.join('visual', 'fixture', group, 'report.json') });
    }
  }
}
