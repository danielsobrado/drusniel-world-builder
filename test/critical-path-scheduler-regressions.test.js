import assert from 'node:assert/strict';
import test from 'node:test';
import { StreamingScheduler, TASK_STAGE } from '../src/world-partition/StreamingScheduler.js';
import { PRIORITY_TIER } from '../src/world-partition/CellPriority.js';
import { FrameSlack } from '../src/editor/performance/FrameSlack.js';
import { DeferredWorkBudget } from '../src/editor/performance/DeferredWorkBudget.js';

const worker = (cellKey, overrides = {}) => ({
  cellKey, stage: TASK_STAGE.WORKER_DISPATCH, priorityTier: PRIORITY_TIER.PREDICTED,
  generation: 1, run: () => {}, ...overrides,
});

test('blocked speculative workers remain in heap order without heap churn', () => {
  const scheduler = new StreamingScheduler({ getCurrentGeneration: () => 1, now: () => 0 });
  for (let i = 0; i < 24; i++) scheduler.enqueue(worker(String(i), { score: i }));
  const before = scheduler.workerQueue.items.slice();
  let pops = 0, pushes = 0;
  const pop = scheduler.workerQueue.pop.bind(scheduler.workerQueue);
  const push = scheduler.workerQueue.push.bind(scheduler.workerQueue);
  scheduler.workerQueue.pop = () => { pops++; return pop(); };
  scheduler.workerQueue.push = task => { pushes++; return push(task); };
  for (let frame = 0; frame < 60; frame++) {
    assert.equal(scheduler.dispatchWorkers({ pauseSpeculativeWorkers: true }), 0);
  }
  assert.equal(pops, 0);
  assert.equal(pushes, 0);
  assert.deepEqual(scheduler.workerQueue.items, before);
});

test('blocked workers still prune stale generations and accept a new critical request', async () => {
  const generations = new Map([['near', 1], ['stale', 1]]);
  const scheduler = new StreamingScheduler({ getCurrentGeneration: key => generations.get(key), now: () => 0 });
  let stale = 0, ran = 0;
  scheduler.enqueue(worker('near', { score: 100 }));
  scheduler.enqueue(worker('stale', { onStale: () => stale++ }));
  generations.set('stale', 2);
  assert.equal(scheduler.dispatchWorkers({ pauseSpeculativeWorkers: true }), 0);
  assert.equal(stale, 1);
  assert.equal(scheduler.workerQueuedCount, 1);
  assert.equal(scheduler.enqueue(worker('stale', { generation: 2, priorityTier: PRIORITY_TIER.CRITICAL,
    run: () => ran++ })), true);
  assert.equal(scheduler.dispatchWorkers({ pauseSpeculativeWorkers: true }), 1);
  await Promise.resolve();
  assert.equal(ran, 1);
});

test('unchanged queued priorities skip heap rebuild while promotion still takes effect', async () => {
  const scheduler = new StreamingScheduler({ getCurrentGeneration: () => 1, now: () => 0 });
  let ran = 0, rebuilds = 0;
  scheduler.enqueue(worker('a', { score: 1 }));
  scheduler.enqueue(worker('b', { score: 1, run: () => ran++ }));
  const rebuild = scheduler.workerQueue.rebuild.bind(scheduler.workerQueue);
  scheduler.workerQueue.rebuild = () => { rebuilds++; rebuild(); };
  for (let i = 0; i < 10; i++) scheduler.refreshPriorities(() => ({ priorityTier: PRIORITY_TIER.PREDICTED, score: 1 }));
  assert.equal(rebuilds, 0);
  scheduler.refreshPriorities(key => ({ priorityTier: key === 'b' ? PRIORITY_TIER.CRITICAL : PRIORITY_TIER.PREDICTED, score: 1 }));
  assert.equal(rebuilds, 1);
  assert.equal(scheduler.dispatchWorkers({ pauseSpeculativeWorkers: true }), 1);
  await Promise.resolve();
  assert.equal(ran, 1);
});

test('deferred GPU upload retains its deduplication key throughout the frame', () => {
  const scheduler = new StreamingScheduler({ getCurrentGeneration: () => 1, now: () => 0 });
  let ran = 0;
  const upload = { cellKey: 'gpu', stage: TASK_STAGE.GPU_UPLOAD, generation: 1,
    priorityTier: PRIORITY_TIER.CRITICAL, run: () => ran++ };
  scheduler.enqueue(upload);
  scheduler.enqueue({ cellKey: 'cpu', generation: 1, run: () => {
    assert.equal(scheduler.enqueue(upload), false);
  } });
  scheduler.update({ maxGpuCommits: 0 });
  assert.equal(scheduler.mainThreadQueuedCount, 1);
  scheduler.update({ maxGpuCommits: 1 });
  assert.equal(ran, 1);
});

test('scheduler clear does not restore deferred uploads or launch already-dispatched callbacks', async () => {
  const scheduler = new StreamingScheduler({ getCurrentGeneration: () => 1, now: () => 0 });
  let ran = 0;
  scheduler.enqueue(worker('worker', { priorityTier: PRIORITY_TIER.CRITICAL, run: () => ran++ }));
  scheduler.enqueue({ cellKey: 'gpu', generation: 1, stage: TASK_STAGE.GPU_UPLOAD,
    priorityTier: PRIORITY_TIER.CRITICAL, run: () => ran++ });
  scheduler.enqueue({ cellKey: 'cpu', generation: 1, run: () => scheduler.clear() });
  scheduler.update({ maxGpuCommits: 0 });
  assert.equal(scheduler.mainThreadQueuedCount, 0);
  await Promise.resolve();
  assert.equal(ran, 0);
});

test('frame timing reset invalidates existing CPU reservations', () => {
  const slack = new FrameSlack({ now: () => 0, targetMs: 16, maximumMs: 4 });
  slack.beginFrame();
  const old = slack.reserve(1, 2);
  assert.ok(old);
  slack.reset();
  assert.equal(old.cancel(), false);
  assert.equal(slack.deferredMs, 0);
  const current = slack.reserve(1, 2);
  assert.ok(current);
  assert.equal(current.cancel(), true);
  assert.equal(slack.deferredMs, 0);
});

test('timing reset also invalidates old upload reservations', () => {
  const budget = new DeferredWorkBudget({ enabled: true, targetFps: 60, reserveMs: 0.5,
    minimumMs: 0.25, maximumMs: 2, maxUploadBytes: 1024 });
  budget.beginFrame();
  const release = budget.reserveUpload(512);
  assert.equal(budget.remainingUploadBytes(), 512);
  budget.resetTimingHistory();
  release();
  assert.equal(budget.uploadReserved, 0);
  assert.equal(budget.remainingUploadBytes(), 1024);
});
