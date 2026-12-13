import assert from 'node:assert/strict';
import test from 'node:test';
import { wetnessFieldNeedsRender, wetnessSunIndependent, wetnessClocksDry } from '../src/editor/weather/wetness/wetnessRedrawPolicy.js';

const state = (clocks, sun = [0, 1, 0], window = 1) => ({ clocks, sun, window });
const needs = (last, now, elapsed = 1) => wetnessFieldNeedsRender(last, now, elapsed, 0.25, true);

test('sun-only motion does not redraw sun-independent unchanged clocks', () => {
  for (const clocks of [[1, 0.8, 1], [1, 1, 1], [0.4, 0.4, 0.45]]) {
    assert.equal(wetnessSunIndependent(clocks), true);
    assert.equal(needs(state(clocks), state(clocks, [1, 0, 0])), false);
    assert.equal(wetnessFieldNeedsRender(state(clocks), state(clocks, [1, 0, 0]), 1, 0.25), true);
  }
});

test('sun-sensitive clocks, including puddles on equal-clock film, redraw', () => {
  for (const clocks of [[0.4, 0.8, 0], [0.4, 0.4, 0.46]]) {
    assert.equal(wetnessSunIndependent(clocks), false);
    assert.equal(needs(state(clocks), state(clocks, [1, 0, 0])), true);
  }
});

test('small clock changes do not qualify for the exact sun-only skip', () => {
  assert.equal(needs(state([1, 1, 1]), state([1, 1, 0.999], [1, 0, 0])), true);
  assert.equal(needs(state([1, 1, 1]), state([1, 1, 0.9])), true);
});

test('terminal dry redraw cannot be lost below the threshold and respects cadence', () => {
  const last = state([0.001, 0.001, 0.001]);
  const dry = state([0, 0, 0]);
  assert.equal(wetnessClocksDry(dry.clocks), true);
  assert.equal(needs(last, dry, 0.1), false);
  assert.equal(needs(last, dry), true);
  assert.equal(needs(dry, state(dry.clocks, [1, 0, 0], 2)), false);
  assert.equal(needs(null, dry), false);
});

test('first wet frame and new terrain are not suppressed; cadence remains intact', () => {
  const last = state([1, 1, 1]);
  assert.equal(needs(null, last, 0), true);
  assert.equal(needs(last, state(last.clocks, last.sun, 2), 0), true);
  assert.equal(needs(last, state([0.8, 1, 1]), 0.1), false);
  assert.equal(needs(last, state([0.8, 1, 1])), true);
});
