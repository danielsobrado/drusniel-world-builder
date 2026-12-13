import assert from 'node:assert/strict';
import test from 'node:test';
import { GpuComputeBudget, bindComputeBudget, cancelComputeWait } from '../src/editor/performance/gpu/GpuComputeBudget.js';
import { EnvironmentalPassScheduler } from '../src/editor/performance/EnvironmentalPassScheduler.js';

const settings = { frameCredits: 10, mandatoryReserveCredits: 4, maxFrameGapMs: 250,
  credits: { fft: 1, snow: 3, occlusion: 8 }, maxDeferralMs: { fft: 34, snow: 34, occlusion: 100 } };

test('unrelated compute kinds on one owner do not inherit an older deadline', () => {
  const b = new GpuComputeBudget(settings), owner = {};
  b.beginFrame(0);
  assert.equal(b.admit(owner, 'fft', 20), false);
  b.beginFrame(34);
  assert.equal(b.admit(owner, 'snow', 10), false);
  assert.equal(b.admit(owner, 'fft', 20), true);
  assert.equal(b.forced, 1);
});

test('mandatory work does not erase another kind deadline', () => {
  const b = new GpuComputeBudget(settings), owner = {};
  b.beginFrame(0);
  assert.equal(b.admit(owner, 'fft', 20), false);
  b.beginFrame(20);
  assert.equal(b.admit(owner, 'snow', 10, true), true);
  b.beginFrame(34);
  assert.equal(b.admit(owner, 'fft', 20), true);
  assert.equal(b.forced, 1);
});

test('kind cancellation is selective and owner cancellation clears every kind', () => {
  const b = new GpuComputeBudget(settings), owner = {}, renderer = {};
  const release = bindComputeBudget(renderer, b);
  try {
    b.beginFrame(0);
    b.admit(owner, 'fft', 20); b.admit(owner, 'snow', 10);
    cancelComputeWait(renderer, owner, 'snow');
    b.beginFrame(34);
    assert.equal(b.admit(owner, 'snow', 10), false);
    assert.equal(b.admit(owner, 'fft', 20), true);
    b.cancel(owner);
    b.beginFrame(68);
    assert.equal(b.admit(owner, 'snow', 10), false);
  } finally { release(); }
});

const denied = { reserveStrict: () => null, run: work => work(), available: () => 0 };

test('canceled weather request starts a new bounded deadline without changing published cadence', () => {
  let time = 0, draws = 0;
  const s = new EnvironmentalPassScheduler({ deadlineHygiene: true }, () => time);
  const draw = () => draws++;
  s.run('wetness', denied, draw, { urgent: true });
  time = 10;
  assert.equal(s.run('wetness', denied, draw, { maxDeferralMs: 20 }), false);
  s.cancel('wetness');
  time = 100;
  assert.equal(s.run('wetness', denied, draw, { maxDeferralMs: 20 }), false);
  time = 120;
  assert.equal(s.run('wetness', denied, draw, { maxDeferralMs: 20 }), true);
  assert.equal(draws, 2);
});

test('location suspension forgets old deadlines but urgent return still runs', () => {
  let time = 0, draws = 0;
  const s = new EnvironmentalPassScheduler({ deadlineHygiene: true }, () => time);
  const draw = () => draws++;
  s.run('wind', denied, draw);
  s.suspend();
  time = 1000;
  assert.equal(s.run('wind', denied, draw), false);
  assert.equal(s.run('wind', denied, draw, { urgent: true }), true);
  assert.equal(draws, 1);
});

test('control retains existing deferral and cancellation does not affect a different key', () => {
  for (const enabled of [false, true]) {
    let time = 0;
    const s = new EnvironmentalPassScheduler({ deadlineHygiene: enabled }, () => time);
    s.run('snow-sand', denied, () => {});
    s.run('wetness', denied, () => {});
    s.cancel('snow-sand');
    time = 100;
    assert.equal(s.run('wetness', denied, () => {}), true);
    assert.equal(s.run('snow-sand', denied, () => {}), !enabled);
  }
});

test('canceling a render request does not reset independent preparation progress', () => {
  let time = 0, progress = 0;
  const s = new EnvironmentalPassScheduler({ deadlineHygiene: true }, () => time);
  const prepare = gate => { if (!gate()) progress++; };
  s.prepare('wetness', denied, prepare);
  s.cancel('wetness');
  time = 50;
  s.prepare('wetness', denied, prepare);
  assert.equal(progress, 1);
  time = 100;
  s.prepare('wetness', denied, prepare);
  assert.equal(progress, 2);
});
