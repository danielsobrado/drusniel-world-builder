import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceResidentAnimation, beginResidentAnimationFade, canReduceResidentAnimation, createResidentAnimationClock } from '../src/editor/actors/ResidentAnimationClock.js';

test('only far cosmetic villagers qualify', () => {
  const record = { kind: 'villager' };
  assert.equal(canReduceResidentAnimation(record, 3, 70, 70), true);
  for (const other of [{ kind: 'paladin' }, { ...record, person: {} }, { ...record, route: [] }]) {
    assert.equal(canReduceResidentAnimation(other, 3, 100, 70), false);
  }
  assert.equal(canReduceResidentAnimation(record, 2, 100, 70), false);
  assert.equal(canReduceResidentAnimation(record, 3, 69, 70), false);
});

test('far update cadence is staggered and preserves accumulated phase', () => {
  for (let seed = 0; seed < 4; seed++) {
    const clock = createResidentAnimationClock(), calls = [];
    for (let frame = 0; frame < 60; frame++) {
      advanceResidentAnimation(clock, 1 / 60, true, frame, seed, dt => calls.push(dt));
    }
    assert.equal(calls.length, 15);
    assert.ok(Math.abs(calls.reduce((a, b) => a + b, 0) + clock.pending - 1) < 1e-12);
  }
});

test('near approach flushes pending time immediately', () => {
  const clock = createResidentAnimationClock(), calls = [];
  advanceResidentAnimation(clock, 0.02, true, 1, 0, dt => calls.push(dt));
  assert.equal(calls.length, 0);
  advanceResidentAnimation(clock, 0.03, false, 2, 0, dt => calls.push(dt));
  assert.equal(calls[0], 0.05);
  assert.equal(clock.pending, 0);
});

test('clip changes flush the old phase before the fade and restore full-rate updates', () => {
  const clock = createResidentAnimationClock(), calls = [];
  advanceResidentAnimation(clock, 0.02, true, 1, 0, dt => calls.push(dt));
  beginResidentAnimationFade(clock, 0.35, dt => calls.push(dt));
  assert.equal(calls[0], 0.02);
  assert.equal(clock.pending, 0);
  for (let frame = 1; frame < 5; frame++) {
    assert.equal(advanceResidentAnimation(clock, 0.02, true, frame, 0, dt => calls.push(dt)), true);
  }
  assert.equal(calls.length, 5);
});

test('long steps cannot accumulate without a mixer update', () => {
  const clock = createResidentAnimationClock(), calls = [];
  advanceResidentAnimation(clock, 0.1, true, 1, 0, dt => calls.push(dt));
  assert.equal(calls[0], 0.1);
  assert.equal(clock.pending, 0);
});
