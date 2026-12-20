import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { adapterProblem } from './machines.mjs';
import { effectiveArmProblem } from './effective.mjs';
import { fixtureShotKey } from './fixtureShots.mjs';
import { labelFixturePixels } from './fixturePixels.mjs';
import { scoreFixtureComparison } from './fixtureScore.mjs';

/** Capture groups for the fixture driver: one per arm and server, each with its `scene@hour` keys. */
export function planFixtureGroups(captures) {
  const groups = new Map();
  for (const capture of captures) {
    const name = `${capture.arm ?? 'base'}-${capture.server}`;
    if (!groups.has(name)) groups.set(name, { name, server: capture.server, arm: capture.arm, shots: new Set() });
    groups.get(name).shots.add(fixtureShotKey(capture.shot));
  }
  return [...groups.values()];
}

/** The driver command for one group (relative to the repository root). */
export function fixtureCommand(group, url, dir, repeats) {
  const args = ['scripts/run-vegetation-fixture-qa.mjs', '--url', url, '--scenes', [...group.shots].join(','),
    '--repeats', String(repeats), '--out', dir];
  if (group.arm) args.push('--vegetationResponse', group.arm);
  return args;
}

/**
 * The pairs to score, in the plan's order: BASE against candidate `off` (control), then `off`
 * against each arm. Each names the group whose repeats give the noise and the candidate group.
 */
export function fixturePairs(captures) {
  const shots = new Map();
  for (const capture of captures) {
    const key = `${capture.job}/${fixtureShotKey(capture.shot)}`;
    if (!shots.has(key)) shots.set(key, { job: capture.job, shot: fixtureShotKey(capture.shot), scene: capture.shot.scene ?? capture.shot.fixture, sides: [] });
    shots.get(key).sides.push(capture);
  }
  const group = capture => `${capture.arm ?? 'base'}-${capture.server}`;
  const pairs = [];
  for (const { job, shot, scene, sides } of shots.values()) {
    // The candidate's `off` capture is planned once and shared by every comparison.
    const off = sides.find(capture => capture.server === 'url' && capture.arm === 'off');
    const base = sides.find(capture => capture.server === 'base');
    if (!off) continue;
    if (base) pairs.push({ key: `${job}/${shot}/control`, job, shot, scene, comparison: 'control', control: group(base), candidate: group(off) });
    for (const arm of sides.filter(capture => capture.server === 'url' && capture.arm !== 'off')) {
      pairs.push({ key: `${job}/${shot}/${arm.arm}`, job, shot, scene, comparison: arm.comparison, control: group(off), candidate: group(arm) });
    }
  }
  return pairs;
}

const close = (a, b, tolerance) => a.length === b.length && a.every((value, i) => Math.abs(value - b[i]) <= tolerance);

/** The recorded camera and sun must agree between the two sides, or the masks would not. */
export function sameFixtureView(a, b) {
  return close(a.camera.position, b.camera.position, 1e-3) && close(a.camera.forward, b.camera.forward, 1e-4)
    && Math.abs(a.camera.fovDegrees - b.camera.fovDegrees) < 1e-6 && close(a.sun, b.sun, 1e-4);
}

async function readImage(file) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels };
}

/** Runs the fixture driver per group, then scores every pair into `scores`. */
export async function runFixtureCaptures({ captures, manifest, servers, out, run, failures, machine, scores }) {
  if (!captures.length) return;
  const reports = new Map();
  const repeats = manifest.thresholds.visual.repeats;
  for (const group of planFixtureGroups(captures)) {
    const dir = path.join(out, 'visual', 'fixture', group.name);
    if (!run(fixtureCommand(group, servers[group.server], dir, repeats))) {
      failures.push(`fixture capture ${group.name} failed`);
      // A BASE that predates the fixture fails only the control; the candidate's arms still run.
      if (group.server === 'base') continue;
      return;
    }
    const report = JSON.parse(await readFile(path.join(dir, 'report.json'), 'utf8'));
    if (!report.passed) failures.push(`fixture ${group.name} failed: ${report.shots?.filter(s => !s.passed).map(s => `${s.key} ${s.failure}`).join('; ')}`);
    const selection = effectiveArmProblem(report.vegetationResponse, group);
    if (selection) failures.push(`fixture ${group.name} ${selection}`);
    const wrongGpu = adapterProblem(machine, report.adapter);
    if (wrongGpu) failures.push(`fixture ${group.name} ${wrongGpu}`);
    reports.set(group.name, { dir, report });
  }
  for (const pair of fixturePairs(captures)) {
    const control = reports.get(pair.control), candidate = reports.get(pair.candidate);
    const a = control?.report.shots.find(shot => shot.key === pair.shot && shot.passed);
    const b = candidate?.report.shots.find(shot => shot.key === pair.shot && shot.passed);
    if (!a || !b) { failures.push(`fixture ${pair.key} is missing a capture`); continue; }
    if (!sameFixtureView(a.description, b.description)) { failures.push(`fixture ${pair.key}: camera or sun differs between ${pair.control} and ${pair.candidate}`); continue; }
    const controlImages = await Promise.all(a.images.map(image => readImage(path.join(control.dir, image))));
    const candidateImages = await Promise.all(b.images.map(image => readImage(path.join(candidate.dir, image))));
    const { width, height } = controlImages[0];
    const { labels } = labelFixturePixels({ width, height, camera: a.description.camera, sun: a.description.sun, scene: a.scene });
    const score = scoreFixtureComparison({ scene: a.scene, control: controlImages, candidate: candidateImages, labels, thresholds: manifest.thresholds.visual });
    if (!score.valid) failures.push(`fixture ${pair.key} is invalid: ${score.problems.join('; ')}`);
    scores.push({ kind: 'fixture', ...pair, ...score,
      owners: { control: a.description, candidate: b.description } });
  }
}
