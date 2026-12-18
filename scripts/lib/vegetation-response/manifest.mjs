import { readFile } from 'node:fs/promises';
import yaml from 'js-yaml';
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
    if (JSON.stringify(job.pattern) !== JSON.stringify(['A1', 'B1', 'B2', 'A2'])) fail(`job ${job.id} must use the ABBA pattern`);
    return;
  }
  if (job.fixture !== undefined) {
    if (!FIXTURES.includes(job.fixture)) fail(`job ${job.id} names unknown fixture ${job.fixture}`);
  } else {
    if (!Array.isArray(job.poses) || job.poses.length === 0) fail(`job ${job.id} needs poses`);
    for (const pose of job.poses) if (!poseIds.has(pose)) fail(`job ${job.id} pose ${pose} is missing`);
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
  validateAcceptanceMachines(manifest.acceptance);
  if (!Array.isArray(manifest.jobs) || manifest.jobs.length === 0) fail('jobs are missing');
  const ids = new Set();
  const poseIds = new Set(looks.poses.map(pose => pose.id));
  for (const job of manifest.jobs) {
    validateJob(job, poseIds);
    if (ids.has(job.id)) fail(`duplicate job ${job.id}`);
    ids.add(job.id);
  }
  return manifest;
}
