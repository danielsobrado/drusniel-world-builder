import assert from 'node:assert/strict';
import test from 'node:test';

import { DeferredWorkBudget } from '../src/editor/performance/DeferredWorkBudget.js';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';
import { StylizedBuildQueue } from '../src/editor/stylized/StylizedBuildQueue.js';

test('end-frame telemetry does not open a deferred-work deadline', () => {
  const budget = new DeferredWorkBudget({
    enabled: true,
    targetFps: 144,
    reserveMs: 0.5,
    minimumMs: 0.25,
    maximumMs: 1.2,
  });

  budget.beginFrame();
  budget.endFrame();

  assert.equal(budget.slack.deadline, null);
});

test('shared shouldYield is stable and non-mutating', () => {
  const budget = new DeferredWorkBudget({
    enabled: true,
    targetFps: 144,
    reserveMs: 0.5,
    minimumMs: 0.25,
    maximumMs: 1.2,
  });

  const gate = budget.shouldYield;
  budget.beginFrame();
  assert.equal(gate, budget.shouldYield);
  assert.equal(gate(), false);
  assert.equal(budget.slack.deadline, null);
});


test('tryRun does not execute after the shared allowance is consumed', () => {
  const budget = new DeferredWorkBudget({
    enabled: true,
    targetFps: 144,
    reserveMs: 0.5,
    minimumMs: 0.25,
    maximumMs: 1.2,
  });

  budget.beginFrame();
  budget.slack.allowanceMs = 0;
  let ran = false;
  const result = budget.tryRun(() => { ran = true; }, 1);

  assert.equal(result, undefined);
  assert.equal(ran, false);
});

test('publication accounting shares one allowance without double-counting water', () => {
  const budget = new DeferredWorkBudget({ enabled: true, targetFps: 144, reserveMs: 0.5,
    minimumMs: 0.25, maximumMs: 1.2, maxUploadBytes: 100 });
  budget.beginFrame();
  assert.equal(budget.canPublish(120), true, 'one indivisible oversized publication can progress');
  PerfCounters.inc('textureBytesUploaded', 40);
  PerfCounters.inc('waterUploadBytes', 40);
  PerfCounters.inc('attributeBytesUploaded', 10);
  PerfCounters.inc('publicationCustomAttributeBytes', 5);
  assert.equal(budget.remainingUploadBytes(), 45);
  assert.equal(budget.canPublish(46), false);
  const release = budget.reserveUpload(30);
  assert.equal(budget.remainingUploadBytes(), 15);
  release(); release();
  assert.equal(budget.remainingUploadBytes(), 45);
  budget.beginFrame();
  assert.equal(budget.remainingUploadBytes(), 100);
});

test('a settling warmup lifts the frame and queue caps and gives back the gameplay budget', () => {
  let now = 0;
  const budget = new DeferredWorkBudget({ enabled: true, targetFps: 144, reserveMs: 0.5,
    minimumMs: 0.25, maximumMs: 3 });
  budget.slack.now = () => now;
  const queue = new StylizedBuildQueue({ buildsPerFrame: 1, budgetMs: 3, now: () => now });
  budget.bindQueue(queue, budget.shouldYield);
  const flush = () => {
    queue.clear();
    for (let key = 0; key < 20; key++) queue.enqueue({ key });
    budget.beginFrame();
    return queue.flush(() => { now += 2; return true; }).built;
  };
  // A frame whose fixed cost already misses 144 Hz leaves draw preparation no strict slack.
  budget.beginFrame(); now += 11; budget.endFrame();

  budget.beginFrame();
  assert.equal(budget.slack.strictAvailable(), 0);
  assert.equal(flush(), 1);

  budget.setWarmup(true);
  budget.beginFrame();
  assert.ok(budget.slack.strictAvailable() > 25);
  assert.equal(flush(), 13, '25 ms of 2 ms jobs, past the queue\'s one-build and 3 ms caps');

  budget.beginFrame();
  budget.setWarmup(false);
  assert.ok(budget.available(Infinity) <= 3, 'ending the warmup mid-frame already restores the cap');
  assert.equal(budget.slack.targetMs, 1000 / 144);
  assert.equal(flush(), 1);
});
