import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadVegetationResponseManifest, validateVegetationResponseManifest } from '../../scripts/lib/vegetation-response/manifest.mjs';
import { planVisualCaptures, planPerfRuns } from '../../scripts/lib/vegetation-response/plan.mjs';
import { effectiveArmProblem } from '../../scripts/lib/vegetation-response/effective.mjs';
import { perfMetrics, scoreRoute } from '../../scripts/lib/vegetation-response/score.mjs';
import { perfArgs, runPerf } from '../../scripts/lib/vegetation-response/perf.mjs';
import { parseVegetationResponseSelection, resolveVegetationResponse } from '../../src/editor/stylized/forest/vegetationResponseSelection.js';
import { parseVegetationResponseSettings } from '../../src/editor/stylized/forest/vegetationResponseSettings.js';

const { manifest, looks } = await loadVegetationResponseManifest(new URL('../../', import.meta.url));
const limits = manifest.thresholds.performance;
const plans = planPerfRuns(manifest, { stage: 'p0', extended: true });
const job = manifest.jobs.find(job => job.suite === 'perf');

function state(arm, release = []) {
  const settings = parseVegetationResponseSettings({ enabled: !!release.length, features: Object.fromEntries(release.map(id => [id, true])) });
  const result = resolveVegetationResponse(settings, parseVegetationResponseSelection(arm));
  const consumers = Object.fromEntries(Object.keys(result.effects).filter(id => result.effects[id]).map(id => [id, ['fixture']]));
  return { ...result, consumers, override: false };
}

test('climate pairs each named pose with its specified weather and its own clear control', () => {
  const names = planVisualCaptures(manifest, 'visual', []).filter(c => c.job === 'climate' && !c.arm).map(c => c.shot.name);
  assert.deepEqual(names, ['wetland-rain-12', 'wetland-off-12', 'core-taiga-snow-12', 'core-taiga-off-12', 'forest-storm-12', 'forest-off-12']);
  const copy = structuredClone(manifest);
  const pairs = copy.jobs.find(job => job.id === 'climate').weatherByPose;
  delete pairs.forest;
  assert.throws(() => validateVegetationResponseManifest({ manifest: copy, looks }), /weatherByPose/);
  pairs.forest = 'snow';
  assert.throws(() => validateVegetationResponseManifest({ manifest: copy, looks }), /missing look shot/);
});

test('the town route runs the imported burg on both sides and procedural poses stay unchanged', () => {
  for (const entry of plans) {
    const args = perfArgs(job, entry, 'http://localhost:5173', 'test.json');
    if (entry.route.pose === 'town') {
      assert.ok(args.includes('settlement-approach'));
      assert.equal(args[args.indexOf('--burg') + 1], '18');
      assert.ok(!args.includes('--pose'));
    } else assert.equal(args[args.indexOf('--pose') + 1], entry.route.pose);
    assert.equal(new URL(args[3]).searchParams.get('vegetationResponse'), entry.arm);
  }
  const copy = structuredClone(manifest);
  delete copy.jobs.find(job => job.suite === 'perf').routes.at(-1).qa;
  assert.throws(() => validateVegetationResponseManifest({ manifest: copy, looks }), /incompatible perf route/);
});

test('a selector alone cannot certify effects, producer connections, consumers or a release', () => {
  const expected = { server: 'url', arm: 'p0' };
  const good = state('p0');
  assert.equal(effectiveArmProblem(good, expected), null);
  assert.equal(effectiveArmProblem(null, { server: 'base', arm: null }), null);
  for (const bad of [null, state('off'), { ...good, effects: state('off').effects },
    { ...good, consumers: {} }, { ...good, override: true }, { ...good, providers: {} }]) assert.ok(effectiveArmProblem(bad, expected));
  const release = { server: 'release', arm: null };
  assert.ok(effectiveArmProblem(state(null), release, ['V01']));
  assert.equal(effectiveArmProblem(state(null, ['V01']), release, ['V01']), null);
});

function report(delta = 0) {
  return { gpuRender: { supported: true, total: { samples: 40, p50Ms: 8 + delta, p95Ms: 11 } },
    summary: { frameCount: 400, frameBufferComplete: true, dt: { p95Ms: 16.5 }, hitchCount: 4 }, cpuUpdate: { p95Ms: 6 } };
}

test('ABBA scoring enforces complete paired samples, absolute frame budget and split outcomes', () => {
  const score = deltas => plans.slice(0, deltas.length * 4).map(entry => ({ ...entry,
    metrics: perfMetrics(report(entry.arm === 'off' ? 0 : deltas[entry.block - 1])) }));
  assert.equal(scoreRoute(score([0.3, 0.1, 0.5]), limits).scores.gpuP50Ms.median.toFixed(1), '0.3');
  assert.equal(scoreRoute(score([0.6, 0.6, 0.6]), limits).status, 'FAILED');
  assert.equal(scoreRoute(score([0.6, 0.4, 0.4]), limits).status, 'EXTEND');
  assert.equal(scoreRoute(score([0.6, 0.4, 0.4, 0.6, 0.4]), limits).status, 'INCONCLUSIVE');
  assert.equal(scoreRoute(score([0.6, 0.4, 0.4, 0.4, 0.4]), limits).status, 'PASS');
  const over = score([0, 0, 0]);
  for (const entry of over) if (entry.arm !== 'off') entry.metrics.frameP95Ms = 16.75;
  assert.equal(scoreRoute(over, limits).status, 'FAILED');
  assert.throws(() => scoreRoute(over.slice(1), limits), /incomplete/);
  assert.throws(() => scoreRoute(over.reverse(), limits), /misordered/);
  const empty = report();
  empty.gpuRender.total.samples = 0;
  assert.throws(() => perfMetrics(empty), /incomplete/);
  assert.throws(() => perfMetrics({ ...report(), cpuUpdate: {} }), /cpuP95Ms/);
});

test('a simulated run adds two blocks only to the ambiguous route and stops on false selection', async t => {
  const out = mkdtempSync(path.join(tmpdir(), 'vegetation-acceptance-'));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  const machine = manifest.acceptance.machines[0];
  const options = { manifest, machine, servers: { url: 'http://localhost:5173' }, options: { stage: 'p0' },
    scores: [], failures: [], captures: [], out };
  let wrong = false;
  const run = args => {
    const file = args.at(-1);
    const arm = new URL(args[3]).searchParams.get('vegetationResponse');
    writeFileSync(file, JSON.stringify({
      ...report(file.includes('core-rainforest-01-B') ? 0.6 : 0), adapter: machine.adapter,
      scenario: { id: args[5], settlementFixture: { burgId: 18 } },
      vegetationResponse: state(wrong ? 'off' : arm),
    }));
    return true;
  };
  await runPerf({ ...options, run });
  assert.deepEqual(options.failures, []);
  assert.equal(options.captures.length, 68);
  assert.deepEqual(options.scores.map(score => score.status), ['EXTEND', 'PASS', 'PASS', 'PASS', 'PASS', 'PASS']);
  wrong = true;
  await runPerf({ ...options, run });
  assert.match(options.failures[0], /selection/);
});

test('plan each clip direction, visibility scene and occlusion time as independent evidence', () => {
  const motion = planVisualCaptures(manifest, 'motion', []).filter(c => !c.arm);
  const job = manifest.jobs.find(job => job.suite === 'motion');
  for (const pose of job.poses) {
    const shots = motion.filter(c => c.shot.pose === pose).map(c => c.shot);
    assert.deepEqual(new Set(shots.map(s => s.clip)), new Set(job.clips));
    assert.deepEqual(shots.filter(s => s.clip === 'lodTransition').map(s => s.reverse), [false, true]);
  }
  const visual = planVisualCaptures(manifest, 'visual', []).filter(c => !c.arm);
  assert.deepEqual(visual.filter(c => c.shot.fixture === 'occlusion').map(c => c.shot.hour), [9, 16]);
  assert.deepEqual(visual.filter(c => c.shot.fixture === 'visibility').map(c => c.shot.scene),
    ['dense-fog', 'sealed-room', 'open-doorway']);
  for (const mutate of [
    m => { m.jobs.find(j => j.suite === 'motion').clips.pop(); },
    m => { m.jobs.find(j => j.fixture === 'visibility').scenes.pop(); },
    m => { m.jobs = m.jobs.filter(j => j.fixture !== 'occlusion'); },
    m => { m.capture.settle.recordFrames--; },
    m => { m.thresholds.motion.jitterSamples = 1; },
  ]) {
    const copy = structuredClone(manifest);
    mutate(copy);
    assert.throws(() => validateVegetationResponseManifest({ manifest: copy, looks }));
  }
});
