import assert from 'node:assert/strict';
import test from 'node:test';
import { EnvironmentalGpuAdvice } from '../src/editor/performance/qa/EnvironmentalGpuAdvice.js';

const settings = { scope: 'world', maxAgeMs: 200, minimumDwellMs: 100, pressureSamples: 2, recoverySamples: 2,
  workloadBudgets: { 'snow-particles': { highMs: 2, lowMs: 1 }, 'ocean-fft': { highMs: 4, lowMs: 2 } } };
const row = gpuMs => ({ groups: 1, measured: 1, gpuMs });
const sample = (frame, snow = 3, ocean = 3, extra = {}) => ({ frame, timestamp: frame * 25, generation: 1,
  scope: 'world', complete: true, expected: 2, measured: 2, totalMs: snow + ocean, untracked: {},
  workloads: { 'snow-particles': row(snow), 'ocean-fft': row(ocean) }, ...extra });
const eligible = ['snow-particles', 'ocean-fft'];
const observe = (policy, s, options = {}) => policy.observe(s, { now: s.timestamp, eligible, ...options });

function selected() {
  const policy = new EnvironmentalGpuAdvice(settings);
  observe(policy, sample(1)); observe(policy, sample(2));
  return policy;
}

test('requires distinct observations and selects one highest relative workload', () => {
  const p = new EnvironmentalGpuAdvice(settings), s = sample(1, 3, 10);
  assert.equal(observe(p, s).recommendation, null);
  for (let i = 0; i < 10; i++) assert.equal(observe(p, { ...s }).reason, 'duplicate');
  assert.deepEqual(observe(p, sample(2, 3, 10)).transition, { from: null, to: 'ocean-fft' });
  assert.equal(observe(p, sample(3, 20, 10)).recommendation, 'ocean-fft');
});

test('hysteresis, minimum dwell and consecutive low samples govern recovery', () => {
  const p = selected();
  assert.equal(observe(p, sample(3, 0.5)).recommendation, 'snow-particles');
  assert.equal(observe(p, sample(4, 0.5)).reason, 'dwell');
  observe(p, sample(5, 1.5));
  assert.equal(observe(p, sample(6, 0.5)).recommendation, 'snow-particles');
  assert.deepEqual(observe(p, sample(7, 0.5)).transition, { from: 'snow-particles', to: null });
  assert.equal(observe(p, sample(8, 8)).recommendation, null);
  assert.equal(observe(p, sample(9, 8)).reason, 'dwell');
});

test('no explicit eligibility means no recommendation; protection revokes immediately', () => {
  const p = new EnvironmentalGpuAdvice(settings);
  observe(p, sample(1), { eligible: [] });
  assert.equal(observe(p, sample(2), { eligible: [] }).recommendation, null);
  const q = selected();
  assert.equal(observe(q, sample(2), { eligible: [] }).reason, 'protected-or-unmeasured');
  assert.equal(observe(q, sample(2)).recommendation, null);
});

test('coverage gaps and absent family observations clear recommendations', () => {
  for (const extra of [{ complete: false }, { measured: 1 }, { untracked: { hiz: { passes: 2 } } },
    { workloads: { mixed: row(6) } }, { workloads: { 'ocean-fft': row(3) } },
    { workloads: { 'snow-particles': { groups: 2, measured: 1, gpuMs: 3 } } }]) {
    assert.equal(observe(selected(), sample(3, 3, 3, extra)).recommendation, null);
  }
});

test('stale, future, mismatched and out-of-order observations revoke advice', () => {
  for (const [s, options] of [[sample(3), { now: 300 }], [sample(3), { now: 0 }],
    [sample(3, 3, 3, { scope: 'location' }), {}], [sample(1), {}], [sample(2, 3, 3, { generation: 0 }), {}]]) {
    assert.equal(observe(selected(), s, options).recommendation, null);
  }
});

test('sample gaps and generation changes require fresh pressure evidence', () => {
  const p = selected();
  assert.deepEqual(observe(p, sample(20)), { recommendation: null, reason: 'sample-gap', transition: { from: 'snow-particles', to: null } });
  assert.equal(observe(p, sample(21)).recommendation, 'snow-particles');
  assert.deepEqual(observe(p, sample(1, 3, 3, { generation: 2 })), { recommendation: null, reason: 'new-generation', transition: { from: 'snow-particles', to: null } });
  assert.equal(observe(p, sample(2, 3, 3, { generation: 2 })).recommendation, 'snow-particles');
});

test('invalid thresholds and protected workload families are rejected', () => {
  for (const change of [{ pressureSamples: 1 }, { recoverySamples: 0 }, { minimumDwellMs: -1 },
    { workloadBudgets: { 'snow-deformation': { highMs: 2, lowMs: 1 } } },
    { workloadBudgets: { 'snow-particles': { highMs: 1, lowMs: 2 } } }]) {
    assert.throws(() => new EnvironmentalGpuAdvice({ ...settings, ...change }), RangeError);
  }
});
