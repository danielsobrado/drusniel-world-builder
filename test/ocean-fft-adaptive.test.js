import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveOceanFftAdaptive } from '../src/editor/water/fft/OceanFftAdaptiveConfig.js';
import { OceanFftAdaptiveCadence } from '../src/editor/water/fft/OceanFftAdaptiveCadence.js';

const settings = resolveOceanFftAdaptive({ enabled: true, pressureHoldMs: 100, recoveryHoldMs: 100 });

test('adaptive config is opt-in and rejects invalid settings', () => {
  assert.equal(resolveOceanFftAdaptive().enabled, false);
  for (const invalid of [{ enabled: 1 }, { enterHeightMeters: 30 }, { exitFrameMs: 25 },
    { reducedUpdateHz: 0 }, { unknown: true }]) assert.throws(() => resolveOceanFftAdaptive(invalid));
});

test('cadence requires sustained elevated pressure and recovers with hysteresis', () => {
  const policy = new OceanFftAdaptiveCadence(settings);
  assert.equal(policy.observe(0, 70), false);
  for (const t of [25, 50, 75]) assert.equal(policy.observe(t, 70), false);
  assert.equal(policy.observe(100, 70), true);
  assert.equal(policy.observe(125, 50), true);
  for (const t of [135, 145, 155, 165, 175, 185, 195, 205, 215]) assert.equal(policy.observe(t, 50), true);
  assert.equal(policy.observe(225, 50), false);
  assert.equal(policy.observe(250, 50), false);
});

test('protected views, low altitude, hidden gaps and clock reversals restore full cadence immediately', () => {
  for (const [next, altitude, protectedView] of [[125, 20, false], [125, -5, false], [125, 100, true],
    [400, 100, false], [50, 100, false], [125, NaN, false]]) {
    const policy = new OceanFftAdaptiveCadence(settings);
    for (const t of [0, 25, 50, 75, 100]) policy.observe(t, 100);
    assert.equal(policy.reduced, true);
    assert.equal(policy.observe(next, altitude, protectedView), false);
  }
});

test('reduced mode cannot defer mandatory work or exceed wall and water deadlines', () => {
  const policy = new OceanFftAdaptiveCadence(settings);
  for (const t of [0, 25, 50, 75, 100]) policy.observe(t, 100);
  const frame = { nowMs: 125, lastMs: 100, timeSeconds: 1.025, lastTimeSeconds: 1 };
  assert.equal(policy.shouldDefer(frame), true);
  for (const override of [{ mandatory: true }, { nowMs: 150 }, { timeSeconds: 1.05 },
    { timeSeconds: 0.9 }, { nowMs: 90 }, { lastMs: null }, { maxWaterGapSeconds: 0.02 }]) {
    assert.equal(policy.shouldDefer({ ...frame, ...override }), false);
  }
});
