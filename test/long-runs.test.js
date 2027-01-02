import test from 'node:test';
import assert from 'node:assert/strict';
import { frameOptions } from '../src/config/FrameArchitecture.js';
import { RUNS } from '../scripts/long-runs/plan.mjs';
import { compare, fairRuns, judge } from '../scripts/long-runs/verdict.mjs';

const run = (arm, measures, rest = {}) => ({ arm, speed: 100, measures: { p50: 10, p95: 14, gpu50: 8, ...measures }, ...rest });
const arms = (a, b, rest) => [run('A', a), run('A', a), run('B', b, rest), run('B', b, rest)];
const cost = { judge: 'cost' };

test('every planned run has its own name, a known judge and two arms to compare', () => {
  assert.equal(new Set(RUNS.map(({ id }) => id)).size, RUNS.length);
  for (const job of RUNS) {
    assert.match(job.order, /^[AB]+$/, job.id);
    assert.equal(judge(job, [run('B', {})]).length, 2, job.id);
    if (new Set(job.order).size === 2) assert.notEqual(job.a, job.b, job.id);
  }
});

test('the street tier switch turns off in the address', () => {
  assert.equal(frameOptions('?streetTierFirst=0').streetTierFirst, false);
  assert.equal(frameOptions('').streetTierFirst, true);
});

test('runs with a fault or a slowed processor do not count', () => {
  const good = run('A', {}), slow = run('B', {}, { speed: 50 }), bad = run('B', {}, { bad: 'another window had the focus' });
  assert.deepEqual(fairRuns([good, run('B', {}), run('A', {}), slow, bad]).length, 3);
  assert.equal(judge(cost, [good, good, slow, bad])[0], 'SAYS NOTHING');
});

test('a change is judged against the noise or its own limit', () => {
  assert.equal(compare(arms({ p95: 14 }, { p95: 15 }), 'p95').change, 1);
  assert.equal(judge(cost, arms({}, {}))[0], 'PASS');
  assert.equal(judge(cost, arms({}, { gpu50: 9 }))[0], 'FAIL');
  assert.equal(judge({ judge: 'cost', limit: 2 }, arms({}, { gpu50: 9 }))[0], 'PASS');
  assert.equal(judge({ judge: 'cost', trade: true }, arms({}, { gpu50: 9 }))[0], 'CHECK');
  assert.equal(judge({ judge: 'notSlower' }, arms({}, { p95: 16 }))[0], 'FAIL');
});

test('houses must be ready sooner without slower frames', () => {
  const late = { townStreetReadyP95Ms: 4000, streamedDrawAtomicOverrunMs: 50 }, early = { ...late, townStreetReadyP95Ms: 2000 };
  assert.equal(judge({ judge: 'sooner' }, arms(late, early))[0], 'PASS');
  assert.equal(judge({ judge: 'sooner' }, arms(late, late))[0], 'CHECK');
  assert.equal(judge({ judge: 'sooner' }, arms(late, { ...early, p95: 20 }))[0], 'FAIL');
});

test('an error seen only with the change on fails it, whatever the address or number in it', () => {
  const messages = ['Error 12 at http://127.0.0.1:5271/a.js'];
  assert.equal(judge(cost, arms({}, {}, { messages }))[0], 'FAIL');
  assert.equal(judge(cost, arms({}, {}).map((one, index) => ({ ...one, messages: [`Error ${index} at http://localhost/b.js`] })))[0], 'PASS');
});
