import { MOTION_CLIPS } from './motionClips.mjs';
import { readFile } from 'node:fs/promises';
import yaml from 'js-yaml';
import { expandReleaseMatrix } from '../look-release-matrix.mjs';
import { planVisualCaptures } from './plan.mjs';
import { validateAcceptanceMachines } from './machines.mjs';

/** Checked-in capture manifest and thresholds for the vegetation response runner (plan V00). */
export const SUITES = Object.freeze(['visual', 'motion', 'perf']);
export const FIXTURES = Object.freeze(['occlusion', 'visibility']);
const THRESHOLD_GROUPS = Object.freeze(['visual', 'grounding', 'motion', 'performance', 'rows']);

export async function loadVegetationResponseManifest(root) {
  const manifest = yaml.load(await readFile(new URL('config/qa/vegetation-response.yaml', root), 'utf8'));
  const looks = JSON.parse(await readFile(new URL('scripts/fixtures/environment-look-shots.json', root), 'utf8'));
  return { manifest, looks };
}

const fail = message => { throw new Error(`Invalid vegetation response manifest: ${message}.`); };
const isHour = hour => Number.isFinite(hour) && hour >= 0 && hour < 24;

function validateThresholds(thresholds) {
  for (const group of THRESHOLD_GROUPS) if (!thresholds?.[group] || typeof thresholds[group] !== 'object') fail(`thresholds.${group} is missing`);
  const walk = (value, path) => {
    if (Array.isArray(value)) value.forEach((item, index) => walk(item, `${path}[${index}]`));
    else if (value && typeof value === 'object') for (const [key, item] of Object.entries(value)) walk(item, `${path}.${key}`);
    else if (!Number.isFinite(value) || value < 0) fail(`${path} must be a nonnegative number`);
  };
  walk(thresholds, 'thresholds');
  for (let id = 1; id <= 9; id++) if (!thresholds.rows[`V0${id}`]) fail(`thresholds.rows.V0${id} is missing`);
}

function validateJob(job, poseIds) {
  if (typeof job?.id !== 'string' || !job.id) fail('every job needs an id');
  if (!SUITES.includes(job.suite)) fail(`job ${job.id} has unsupported suite ${job.suite}`);
  if (job.suite === 'perf') {
    if (!Array.isArray(job.routes) || job.routes.length === 0) fail(`job ${job.id} needs routes`);
    for (const route of job.routes) if (!poseIds.has(route.pose)) fail(`job ${job.id} route pose ${route.pose} is missing`);
    if (new Set(job.routes.map(route => route.pose)).size !== job.routes.length) fail('duplicate perf route');
    if (job.qa !== 'chunk-cross' || JSON.stringify(job.stages) !== JSON.stringify(['p0', 'all', 'release'])) fail('invalid perf stages');
    if (JSON.stringify(job.pattern) !== JSON.stringify(['A1', 'B1', 'B2', 'A2'])) fail(`job ${job.id} must use the ABBA pattern`);
    return;
  }
  if (job.suite === 'motion' && (!Array.isArray(job.clips) || job.clips.length !== MOTION_CLIPS.length
    || !MOTION_CLIPS.every(clip => job.clips.includes(clip)))) fail('missing or duplicate motion clips');
  if (job.fixture === 'visibility' && (!Array.isArray(job.scenes) || job.scenes.length !== 3
    || !['dense-fog', 'sealed-room', 'open-doorway'].every(scene => job.scenes.includes(scene)))) fail('incomplete visibility scenes');
  if (job.fixture !== undefined) {
    if (!FIXTURES.includes(job.fixture)) fail(`job ${job.id} names unknown fixture ${job.fixture}`);
  } else {
    if (!Array.isArray(job.poses) || job.poses.length === 0) fail(`job ${job.id} needs poses`);
    for (const pose of job.poses) if (!poseIds.has(pose)) fail(`job ${job.id} pose ${pose} is missing`);
    if (job.weatherByPose !== undefined) {
      const pairs = job.weatherByPose;
      if (job.weather !== undefined || !pairs || Object.keys(pairs).length !== job.poses.length
        || !job.poses.every(pose => typeof pairs[pose] === 'string' && pairs[pose] !== 'off')) {
        fail(`job ${job.id} needs one weatherByPose entry per pose`);
      }
    } else if (typeof job.weather !== 'string') fail(`job ${job.id} needs weather`);
    if (new Set(job.poses).size !== job.poses.length) fail(`job ${job.id} repeats a pose`);
  }
  if (!Array.isArray(job.hours) || job.hours.length === 0 || !job.hours.every(isHour)) fail(`job ${job.id} needs hours in [0, 24)`);
}

export function validateVegetationResponseManifest({ manifest, looks }) {
  if (manifest?.schemaVersion !== 1) fail('schemaVersion must be 1');
  const capture = manifest.capture;
  if (capture?.seed !== 4217 || capture.viewport?.width !== 1600 || capture.viewport?.height !== 900 || capture.viewport?.deviceScaleFactor !== 1) {
    fail('capture must freeze seed 4217 at 1600 x 900, DPR 1');
  }
  if (capture.controlArm !== 'off') fail('the control arm must be off');
  validateThresholds(manifest.thresholds);
  const motion = manifest.thresholds.motion;
  if (capture.settle?.warmupFrames !== 32 || capture.settle.recordFrames !== 120 || capture.settle.hz !== 60
    || motion.jitterSamples !== 8 || motion.errorPercentile !== 95 || motion.uncoveredFrames !== 4
    || motion.edgeLinearLuminanceMin !== 0.08) fail('invalid motion capture or scoring settings');
  validateAcceptanceMachines(manifest.acceptance);
  if (!Array.isArray(manifest.jobs) || manifest.jobs.length === 0) fail('jobs are missing');
  const ids = new Set();
  const poseIds = new Set(looks.poses.map(pose => pose.id));
  for (const job of manifest.jobs) {
    validateJob(job, poseIds);
    if (ids.has(job.id)) fail(`duplicate job ${job.id}`);
    ids.add(job.id);
  }
  for (const fixture of FIXTURES) {
    if (manifest.jobs.filter(job => job.suite === 'visual' && job.fixture === fixture).length !== 1) fail('missing or duplicate fixture ' + fixture);
  }
  if (manifest.jobs.filter(job => job.suite === 'motion').length !== 1) fail('expected one motion job');
  const names = new Set([...looks.shots, ...expandReleaseMatrix(looks.matrix, looks.shots)]
    .map(shot => `${shot.pose}-${shot.weather}-${shot.hour}`));
  for (const { shot } of planVisualCaptures(manifest, 'visual', [])) {
    if (shot.name && !names.has(shot.name)) fail(`missing look shot ${shot.name}`);
  }
  const perfJobs = manifest.jobs.filter(job => job.suite === 'perf');
  if (perfJobs.length !== 1) fail('expected one perf job');
  for (const route of perfJobs[0].routes) {
    const pose = looks.poses.find(entry => entry.id === route.pose);
    if (pose.world === 'procedural' && !route.qa) continue;
    if (pose.world !== 'ilondar' || route.qa !== 'settlement-approach' || !Number.isInteger(route.burg)
      || route.burg !== pose.burgId || !(route.timeoutMs > 0)) fail(`incompatible perf route for ${route.pose}`);
  }
  const limits = manifest.thresholds.performance;
  for (const key of ['gpuP50Ms', 'gpuP95Ms', 'cpuP95Ms', 'frameP95Ms', 'frameBudgetMs']) {
    if (!Number.isFinite(limits[key])) fail(`missing performance limit ${key}`);
  }
  if (limits.blocks !== 3 || limits.extendedBlocks !== 5 || limits.minPassingOfExtended !== 4) fail('invalid ABBA block counts');
  return manifest;
}
