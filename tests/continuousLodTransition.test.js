import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advanceContinuousLodTransition as advance,
  bridgeGoal,
  holdContinuousLodTransition,
} from '../src/editor/stylized/lod/continuousLodTransition.js';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';

const DURATION = 1000;
const THRESHOLDS = Array.from({ length: 101 }, (_, index) => index / 100);

function visible(rep, threshold) {
  const oriented = rep.ditherDirection < 0 ? 1 - threshold : threshold;
  return oriented <= rep.fade;
}

function settledAt(band, timestamp = 0) {
  const first = advance(null, band, timestamp, DURATION);
  return advance(first, band, timestamp + DURATION, DURATION);
}

function pairAt(progress, from = 'near', to = 'proxy') {
  const start = advance(settledAt(from), to, 2000, DURATION);
  return advance(start, to, 2000 + progress * DURATION, DURATION);
}

function maskOf(state) {
  return state.representations.map(rep => THRESHOLDS.map(h => visible(rep, h)));
}

function distinctBands(state) {
  return new Set(state.representations.filter(rep => rep.fade > 0).map(rep => rep.band)).size;
}

test('reversal keeps coverage and every pixel mask at the reversal timestamp', () => {
  for (const p of [0.1, 0.49, 0.5, 0.51, 0.9]) {
    const before = pairAt(p);
    const reversed = advance(before, 'near', before.updatedAt, DURATION);
    assert.ok(Math.abs(reversed.coverage - p) < 1e-9, `coverage at ${p}`);
    assert.equal(reversed.from, 'near');
    assert.equal(reversed.target, 'proxy');
    assert.equal(reversed.goal, 'near');
    assert.deepEqual(maskOf(reversed), maskOf(before), `masks at ${p}`);
    assert.deepEqual(reversed.representations.map(rep => rep.ditherDirection), [-1, 1]);
  }
});

test('a reversal at 0.3 returns to A after 0.3 of the duration, not a full restart', () => {
  const reversed = advance(pairAt(0.3), 'near', 2300, DURATION);
  const almost = advance(reversed, 'near', 2599, DURATION);
  assert.equal(almost.complete, false);
  const back = advance(almost, 'near', 2600, DURATION);
  assert.equal(back.complete, true);
  assert.equal(back.target, 'near');
  assert.deepEqual(back.representations.map(rep => [rep.band, rep.fade]), [['near', 1]]);
});

test('repeated reversals stay monotonic toward the current goal and settle', () => {
  let state = pairAt(0.2);
  let time = state.updatedAt;
  const goals = ['near', 'proxy', 'near', 'proxy'];
  for (const goal of goals) {
    // Time already elapsed travels toward the old goal; the reversal happens now.
    state = advance(state, goal, time, DURATION);
    let last = state.complete ? (goal === 'proxy' ? 0 : 1) : state.coverage;
    for (let step = 0; step < 3; step += 1) {
      time += 50;
      state = advance(state, goal, time, DURATION);
      if (state.complete) break;
      if (goal === 'proxy') assert.ok(state.coverage >= last); else assert.ok(state.coverage <= last);
      last = state.coverage;
      assert.ok(distinctBands(state) <= 2);
    }
  }
  while (!state.complete) { time += 100; state = advance(state, 'proxy', time, DURATION); }
  assert.equal(state.target, 'proxy');
  const again = advance(state, 'proxy', time + 500, DURATION);
  assert.equal(again, state, 'settled state keeps its identity');
});

test('a third band bridges to the nearest endpoint and never overlaps three bands', () => {
  for (const [p, endpoint] of [[0.3, 'near'], [0.7, 'proxy']]) {
    let state = advance(pairAt(p), 'impostor', 2000 + p * DURATION, DURATION);
    assert.equal(state.goal, endpoint);
    assert.equal(state.desired, 'impostor');
    let time = state.updatedAt;
    let sawImpostorPair = false;
    for (let step = 0; step < 40; step += 1) {
      time += 50;
      state = advance(state, 'impostor', time, DURATION);
      assert.ok(distinctBands(state) <= 2);
      assert.ok(state.representations.length <= 2);
      if (state.target === 'impostor' && state.from === endpoint) sawImpostorPair = true;
      if (state.complete) break;
    }
    assert.ok(sawImpostorPair, `bridges through ${endpoint}`);
    assert.equal(state.complete, true);
    assert.equal(state.target, 'impostor');
  }
});

test('an exact half-way tie keeps the current travel goal', () => {
  const half = pairAt(0.5);
  assert.equal(bridgeGoal(half), 'proxy');
  const bridged = advance(half, 'impostor', half.updatedAt, DURATION);
  assert.equal(bridged.goal, 'proxy');
  const reversed = advance(half, 'near', half.updatedAt, DURATION);
  assert.equal(bridgeGoal(reversed), 'near');
});

test('multiple retargets coalesce to the latest intent without a backlog', () => {
  const before = PerfCounters.get('lodTransitionCoalesced');
  let state = advance(pairAt(0.4), 'impostor', 2400, DURATION);
  state = advance(state, 'cluster', 2410, DURATION);
  state = advance(state, 'culled', 2420, DURATION);
  assert.equal(PerfCounters.get('lodTransitionCoalesced') - before, 2);
  let time = 2420;
  while (!(state.complete && state.target === 'culled')) {
    time += 100;
    state = advance(state, 'culled', time, DURATION);
    assert.ok(['near', 'culled'].includes(state.target) || state.target === 'proxy');
    assert.ok(time < 6000, 'no queued stale destinations');
  }
  assert.equal(state.from, 'culled');
});

test('desired returning to the pair during a bridge reverses within it', () => {
  const bridged = advance(pairAt(0.3), 'impostor', 2300, DURATION);
  assert.equal(bridged.goal, 'near');
  const back = advance(bridged, 'proxy', 2300, DURATION);
  assert.equal(back.goal, 'proxy');
  assert.ok(Math.abs(back.coverage - 0.3) < 1e-9);
});

test('arrival from culled and an intended cull fade with fixed orientations', () => {
  const arriving = advance(null, 'near', 0, DURATION);
  assert.deepEqual(arriving.representations.map(rep => [rep.band, rep.fade, rep.ditherDirection]),
    [['culled', 1, -1], ['near', 0, 1]]);
  assert.equal(advance(null, 'culled', 0, DURATION).complete, true);
  const leaving = advance(settledAt('proxy'), 'culled', 3000, DURATION);
  const half = advance(leaving, 'culled', 3500, DURATION);
  assert.deepEqual(half.representations.map(rep => [rep.band, rep.fade]), [['proxy', 0.5], ['culled', 0.5]]);
});

test('repeated, backwards and non-finite clocks never advance, rewind or produce NaN', () => {
  const state = pairAt(0.4);
  assert.equal(advance(state, 'proxy', state.updatedAt, DURATION), state);
  const backwards = advance(state, 'proxy', state.updatedAt - 500, DURATION);
  assert.ok(Math.abs(backwards.coverage - 0.4) < 1e-9);
  assert.equal(backwards.updatedAt, state.updatedAt - 500);
  const nan = advance(state, 'proxy', Number.NaN, DURATION);
  assert.ok(Math.abs(nan.coverage - 0.4) < 1e-9);
  for (const duration of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
    const next = advance(state, 'proxy', state.updatedAt + 10, duration);
    assert.ok(Number.isFinite(next.coverage) && next.coverage >= 0 && next.coverage <= 1);
    for (const rep of next.representations) assert.ok(Number.isFinite(rep.fade) && rep.fade >= 0);
  }
  const gap = advance(state, 'proxy', state.updatedAt + 1e9, DURATION);
  assert.equal(gap.complete, true);
});

test('a duration change keeps coverage and applies the new speed prospectively', () => {
  const state = pairAt(0.5);
  const slower = advance(state, 'proxy', state.updatedAt + 500, 2000);
  assert.ok(Math.abs(slower.coverage - 0.75) < 1e-9);
});

test('holding re-anchors without advancing, so a data gap spends no fade time', () => {
  const state = pairAt(0.2);
  const held = holdContinuousLodTransition(state, state.updatedAt + 800);
  assert.ok(Math.abs(held.coverage - 0.2) < 1e-9);
  const resumed = advance(held, 'proxy', held.updatedAt + 100, DURATION);
  assert.ok(Math.abs(resumed.coverage - 0.3) < 1e-9);
  const settled = settledAt('near');
  assert.equal(holdContinuousLodTransition(settled, 99999), settled);
});

test('legacy-shaped states are adopted with their current coverage', () => {
  const legacy = { from: 'near', target: 'proxy', startedAt: 0, complete: false,
    representations: [{ band: 'near', fade: 0.6, ditherDirection: -1 }, { band: 'proxy', fade: 0.4, ditherDirection: 1 }] };
  const adopted = advance(legacy, 'near', 0, DURATION);
  assert.equal(adopted.continuous, true);
  assert.ok(Math.abs(adopted.coverage - 0.4) < 1e-9);
  assert.equal(adopted.goal, 'near');
  const legacySettled = { from: 'near', target: 'near', startedAt: 0, complete: true,
    representations: [{ band: 'near', fade: 1, ditherDirection: 1 }] };
  assert.equal(advance(legacySettled, 'near', 10, DURATION).target, 'near');
});

test('reversals and bridges are counted', () => {
  const reversals = PerfCounters.get('lodTransitionReversals');
  const bridges = PerfCounters.get('lodTransitionBridges');
  const reversed = advance(pairAt(0.3), 'near', 2300, DURATION);
  advance(reversed, 'impostor', 2300, DURATION);
  assert.equal(PerfCounters.get('lodTransitionReversals') - reversals, 1);
  assert.equal(PerfCounters.get('lodTransitionBridges') - bridges, 1);
});
