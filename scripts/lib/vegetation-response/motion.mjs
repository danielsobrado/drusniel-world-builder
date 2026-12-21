import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { adapterProblem } from './machines.mjs';
import { scoreClip } from './motionClips.mjs';

/**
 * Motion suite: BASE without overrides, candidate `off` twice, then each arm, every one drawn by
 * run-vegetation-motion-clips.mjs in the same clip order. Each clip of an arm is scored against
 * `off` on the same pixels. The A/A noise is the difference between the two `off` runs: BASE is
 * another revision, and the world a clip sees depends on the poses drawn before it (measured on
 * laptop-rtx5050, 2026-12-21: rainforest `calm` read 0.0102 after three other poses, 0.0059
 * first), so BASE against `off` is the control comparison, never the noise.
 */
export async function runMotion({ manifest, options, servers, out, run, captures, failures, machine, scores }) {
  const job = manifest.jobs.find(item => item.suite === 'motion');
  if (!job) throw new Error('The manifest has no motion job.');
  const sides = [['base', 'base', null], ['off', 'url', 'off'], ['off-repeat', 'url', 'off'], ...options.arms.map(arm => [arm, 'url', arm])];
  const reports = {};
  for (const [name, server, arm] of sides) {
    const dir = path.join(out, 'motion', `${name}-${server}`);
    const args = ['scripts/run-vegetation-motion-clips.mjs', '--url', servers[server], '--poses', job.poses.join(','), '--clips', job.clips.join(','), '--out', dir];
    if (arm) args.push('--arm', arm);
    const ok = run(args);
    const report = JSON.parse(await readFile(path.join(dir, 'report.json'), 'utf8').catch(() => 'null'));
    if (!report) { failures.push(`motion ${name} wrote no report`); return; }
    const wrongGpu = adapterProblem(machine, report.adapter);
    if (wrongGpu) { failures.push(`motion ${name} ${wrongGpu}`); return; }
    if (!ok) failures.push(`motion ${name} failed: ${report.clips.filter(clip => !clip.passed).map(clip => `${clip.pose}/${clip.clip}: ${clip.failure}`).join('; ')}`);
    reports[name] = report;
    captures.push({ group: `motion-${name}`, arm, server, report: path.relative(out, path.join(dir, 'report.json')) });
  }
  const clipOf = (name, clip) => reports[name]?.clips.find(item => item.pose === clip.pose && item.clip === clip.clip);
  for (const arm of options.arms) for (const control of reports.off?.clips ?? []) {
    const repeat = clipOf('off-repeat', control), candidate = clipOf(arm, control);
    if (!repeat?.passed || !control.passed || !candidate?.passed) { scores.push({ suite: 'motion', arm, pose: control.pose, clip: control.clip, verdict: 'INVALID' }); continue; }
    const noise = Math.abs(repeat.error - control.error);
    const verdict = scoreClip({ control, candidate, noise });
    scores.push({ suite: 'motion', arm, pose: control.pose, clip: control.clip, noise, control: control.error, candidate: candidate.error,
      controlEdge: control.edge, candidateEdge: candidate.edge, ...verdict });
    if (verdict.verdict === 'FAILED' || verdict.verdict === 'INVALID') failures.push(`motion ${arm} ${control.pose}/${control.clip}: ${verdict.verdict} ${verdict.reason ?? ''}`.trim());
  }
}
