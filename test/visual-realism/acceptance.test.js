// P12 tests (docs/plans/visual-realism/11-acceptance-2026-12-20.md, "Verdict and
// recovery", and the P8–P12 vectors of 12-examples-2026-12-20.md).
import assert from 'node:assert/strict';
import test from 'node:test';
import { FEATURE_GROUPS, bisectGroups, desktopGates, nearestRank, pairedVerdict } from '../../src/render/realism/acceptance/verdict.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} ≈ ${b}`);

test('nearest-rank percentiles', () => {
  const x = [5, 1, 4, 2, 3, 10, 9, 8, 7, 6];
  assert.equal(nearestRank(x, 0.5), 5);
  assert.equal(nearestRank(x, 0.95), 10);
  assert.equal(nearestRank(x, 0.01), 1);
  assert.equal(nearestRank([], 0.5), null);
});

test('the CPU vector classifies as a regression', () => {
  const v = pairedVerdict({ A1: 4.0, A2: 4.1, B1: 4.4, B2: 4.38 }, 0.25);
  near(v.d1, 0.4);
  near(v.d2, 0.28);
  near(v.spread, 0.1);
  near(v.delta, 0.34);
  assert.equal(v.verdict, 'regression');
  assert.equal(pairedVerdict({ A1: 4.0, A2: 4.0, B1: 4.4, B2: 4.1 }, 0.25).verdict, 'inconclusive', 'pairs straddle the gate');
  assert.equal(pairedVerdict({ A1: 4.0, A2: 4.0, B1: 4.1, B2: 4.05 }, 0.25).verdict, 'neutral');
});

const goodRoute = {
  evidenceComplete: true, candidateFrameP95: 15.9, newSyncCompiles: 0, reproducibleSpikes: 0, newReadinessFailures: 0,
  cpuP95: { A1: 4, A2: 4.02, B1: 4.1, B2: 4.08 }, gpuP95: { A1: 14.2, A2: 14.2, B1: 15, B2: 15.1 },
};

test('desktop gates: pass, absolute failure, GPU headroom, missing evidence is BLOCKED', () => {
  assert.equal(desktopGates(goodRoute, { gpuHeadroomMs: 2.4666667 }).status, 'NATIVE_PASS');
  assert.equal(desktopGates({ ...goodRoute, candidateFrameP95: 16.8 }, { gpuHeadroomMs: 2.4666667 }).status, 'FAIL');
  assert.equal(desktopGates({ ...goodRoute, gpuP95: { A1: 14.2, A2: 14.2, B1: 16.8, B2: 16.9 } }, { gpuHeadroomMs: 2.4666667 }).status, 'FAIL');
  assert.equal(desktopGates({ ...goodRoute, evidenceComplete: false }, { gpuHeadroomMs: 2.4666667 }).status, 'BLOCKED');
  assert.equal(desktopGates({ ...goodRoute, controlFailure: true }, { gpuHeadroomMs: 2.4666667 }).status, 'FAIL', 'a control failure is never a pass');
});

test('bisection finds a single group, two independent groups and an interaction', () => {
  const calls = [];
  const only = culprit => enabled => (calls.push(enabled), enabled.includes(culprit));
  assert.deepEqual(bisectGroups([...FEATURE_GROUPS], only('P7')), ['P7']);
  assert.ok(calls[0].includes('P1-2'), 'the lower half is tried first');
  assert.deepEqual(bisectGroups([...FEATURE_GROUPS], e => e.includes('P3') || e.includes('P9')), ['P3', 'P9']);
  const interaction = e => e.includes('P4') && e.includes('P8');
  assert.deepEqual(bisectGroups([...FEATURE_GROUPS], interaction), ['P4', 'P8']);
});
