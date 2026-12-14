import assert from 'node:assert/strict';
import test from 'node:test';
import { ReflectionCaptureSchedule } from '../src/render/reflections/ReflectionCaptureSchedule.js';
import { RENDER_ENHANCEMENT_DEFAULTS } from '../src/config/RenderEnhancements.js';
import { FrameSlack } from '../src/editor/performance/FrameSlack.js';
import { DeferredWorkBudget } from '../src/editor/performance/DeferredWorkBudget.js';
import { setUnderwaterBlend } from '../src/editor/water/underwaterState.js';
import { StylizedSurfaceView } from '../src/editor/stylized/StylizedSurfaceViewBase.js';

test('reflection scheduling keeps the default cadence and honors custom strides', () => {
  for (const stride of [1, 4, 7, 16]) {
    const schedule = new ReflectionCaptureSchedule({ ...RENDER_ENHANCEMENT_DEFAULTS.waterReflections, captureFrameStride: stride });
    const turns = Array.from({ length: 50 }, (_, frame) => schedule.nextFrame() ? frame : null).filter(frame => frame !== null);
    assert.deepEqual(turns, Array.from({ length: Math.ceil(50 / stride) }, (_, index) => index * stride));
  }
});

test('reflection reservations estimate cube and planar work independently without reducing the capture cadence', () => {
  const schedule = new ReflectionCaptureSchedule({ initialCaptureCpuMs: 3, captureSafetyFactor: 1.5 });
  assert.equal(schedule.budgetMs('cube'), 4.5);
  assert.equal(schedule.budgetMs('planar'), 4.5);
  schedule.record('cube', 1);
  assert.equal(schedule.budgetMs('cube'), 1.5);
  schedule.record('planar', 8);
  assert.equal(schedule.budgetMs('planar'), 12);
  schedule.record('cube', 5);
  assert.equal(schedule.budgetMs('cube'), 7.5, 'expensive work raises the estimate immediately');
  schedule.record('cube', 1);
  assert.equal(schedule.budgetMs('cube'), 6, 'cheaper work relaxes the estimate gradually');
  schedule.record('cube', NaN);
  assert.equal(schedule.budgetMs('cube'), 6);
  const slack = new FrameSlack({ targetMs: 20, reserveMs: 0, now: () => 0 }); slack.beginFrame();
  const reservation = slack.reserve(0, schedule.budgetMs('planar'));
  assert.equal(slack.deferredMs, 12);
  reservation.cancel(); assert.equal(slack.deferredMs, 0);
  const zero = new ReflectionCaptureSchedule({}); zero.record('cube', 0);
  assert.ok(zero.budgetMs('cube') > 0, 'coarse clocks cannot starve future captures with a zero reservation');
});

test('reflection captures avoid contended frames without indefinite deferral', () => {
  const schedule = new ReflectionCaptureSchedule({ maxCaptureDeferralMs: 100 });
  const reservation = {};
  const settings = { estimate: 4, contended: true, reserve: () => reservation, reserveStrict: () => null };
  assert.equal(schedule.reserve({ ...settings, now: 10 }), null);
  assert.equal(schedule.reserve({ ...settings, now: 109 }), null);
  assert.equal(schedule.reserve({ ...settings, now: 110 }), reservation);
  assert.equal(schedule.reserve({ ...settings, now: 111, reserveStrict: () => reservation }), reservation);
  assert.equal(schedule.reserve({ ...settings, now: 112, contended: false }), reservation);
});

test('an uncontended refusal still ages the capture', () => {
  const schedule = new ReflectionCaptureSchedule({ maxCaptureDeferralMs: 100 });
  const refused = { estimate: 4, contended: false, reserve: () => null, reserveStrict: () => null };
  assert.equal(schedule.reserve({ ...refused, now: 10 }), null);
  assert.equal(schedule.overdue(109), false);
  assert.equal(schedule.reserve({ ...refused, now: 109 }), null);
  assert.equal(schedule.overdue(110), true);
  assert.deepEqual(schedule.reserve({ ...refused, now: 111, reserve: () => ({}) }), {});
  assert.equal(schedule.overdue(1000), false);
});

test('an overdue capture reserves before other queues spend every frame', () => {
  let now = 0;
  const budget = new DeferredWorkBudget({ enabled: true, targetFps: 144, reserveMs: 0.5, minimumMs: 0.25, maximumMs: 3 });
  budget.slack.now = () => now;
  const schedule = new ReflectionCaptureSchedule({ maxCaptureDeferralMs: 100 });
  const surface = { reflectionReservation: null, reserveDeferredWork: max => budget.reserve(max),
    reflections: { captureSchedule: schedule, captureBudgetMs: 5, gpuPressure: { busy: false } } };
  const frame = () => {
    budget.slack.beginFrame();
    StylizedSurfaceView.prototype.reserveOverdueReflection.call(surface, now);
    const early = surface.reflectionReservation;
    const spent = budget.reserve(Infinity);
    spent?.run(() => { now += 4; });
    now += 8;
    const late = early ?? schedule.reserve({ now, estimate: 5, contended: false,
      reserve: surface.reserveDeferredWork, reserveStrict: max => budget.reserveStrict(max) });
    budget.slack.endFrame();
    return { early, late, spent };
  };
  frame();
  let frames = 0, result;
  do result = frame(); while (!result.early && !result.late && ++frames < 30);
  assert.ok(result.early, 'the late turn never gets the spent allowance, so the early one must');
  assert.ok(now < 200, 'the deferral limit bounds the wait');
  assert.equal(result.spent, null, 'the capture takes the shared allowance instead of adding one');
  let captured = false;
  surface.reflections.gpuPressure.busy = true;
  StylizedSurfaceView.prototype.reserveOverdueReflection.call(surface, now);
  surface.reflectionReservation?.run(() => { captured = true; });
  assert.equal(captured, false, 'a busy GPU queue takes no reservation');
});

test('overdue reservation does not debit the budget before a future capture or under water', () => {
  let reservations = 0;
  const surface = { reflectionReservation: null, reserveDeferredWork: () => { reservations++; return {}; },
    reflections: { captureSchedule: { overdue: () => true }, captureBudgetMs: 5,
      gpuPressure: { busy: false }, nextCapture: 100 } };
  try {
    StylizedSurfaceView.prototype.reserveOverdueReflection.call(surface, 99);
    assert.equal(reservations, 0);
    setUnderwaterBlend(1);
    StylizedSurfaceView.prototype.reserveOverdueReflection.call(surface, 100);
    assert.equal(reservations, 0);
    setUnderwaterBlend(0);
    StylizedSurfaceView.prototype.reserveOverdueReflection.call(surface, 100);
    assert.equal(reservations, 1);
  } finally { setUnderwaterBlend(0); }
});
