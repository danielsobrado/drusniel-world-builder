import assert from 'node:assert/strict';
import test from 'node:test';
import { breakerDensity, integrateBreakerFoam, oceanBreakerStep, resolveOceanBreakers } from '../src/editor/water/fft/OceanBreakerConfig.js';

test('breaker settings are opt-in, bounded and reject unknown keys', () => {
  assert.equal(resolveOceanBreakers().enabled, false);
  for (const value of [null, [], { enabled: 1 }, { fullJacobian: 0.9 }, { chop: Infinity },
    { lifetimeSeconds: 0 }, { windDriftFraction: -1 }, { typo: true }]) {
    assert.throws(() => resolveOceanBreakers(value));
  }
});

test('compression produces foam, expansion does not', () => {
  const s = resolveOceanBreakers();
  assert.equal(breakerDensity(1, s), 0);
  assert.equal(breakerDensity(s.fullJacobian, s), 1);
  assert.ok(Math.abs(breakerDensity((s.onsetJacobian + s.fullJacobian) / 2, s) - 0.5) < 1e-12);
});

test('constant forcing is frame-rate independent and foam decays exponentially', () => {
  const s = resolveOceanBreakers();
  const one = integrateBreakerFoam(0, 0.7, 1, s);
  let many = 0;
  for (let i = 0; i < 60; i++) many = integrateBreakerFoam(many, 0.7, 1 / 60, s);
  assert.ok(Math.abs(one - many) < 1e-12);
  assert.ok(Math.abs(integrateBreakerFoam(1, 0, 2, s) - Math.exp(-1)) < 1e-12);
  assert.ok(one > 0 && one < 1);
});

test('first frame, rewind and skipped intervals invalidate history', () => {
  for (const previous of [NaN, 2, 0]) assert.deepEqual(oceanBreakerStep(previous, 1, 0.5), { reset: true, dt: 0 });
  assert.deepEqual(oceanBreakerStep(1, 1, 0.5), { reset: false, dt: 0 });
  assert.deepEqual(oceanBreakerStep(1, 1.25, 0.5), { reset: false, dt: 0.25 });
});
