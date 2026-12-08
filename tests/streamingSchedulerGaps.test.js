import assert from 'node:assert/strict';
import test from 'node:test';

import { DeferredWorkBudget } from '../src/editor/performance/DeferredWorkBudget.js';
import {
  StreamingPublicationScheduler,
  StreamingTaskResult,
} from '../src/editor/performance/StreamingPublicationScheduler.js';
import { StreamingBackpressure } from '../src/editor/performance/StreamingBackpressure.js';
import { LongAnimationFrameObserver } from '../src/editor/performance/qa/LongAnimationFrameObserver.js';
import { InfiniteTerrainView } from '../src/editor/InfiniteTerrainView.js';
import { TerrainCommitQueue, createTerrainCommitJob } from '../src/editor/world/TerrainCommitQueue.js';
import { createTerrainChunkDescriptor } from '../src/editor/world/TerrainStreamingPlan.js';
import { DeferredDrawWarmup } from '../src/render/preparation/DeferredDrawWarmup.js';

function createStubBudget({ yieldAfterSlices = Number.POSITIVE_INFINITY } = {}) {
  let runs = 0;
  return {
    shouldYield: () => runs >= yieldAfterSlices,
    run: (fn) => {
      runs += 1;
      return fn();
    },
    available: (maxMs) => (runs >= yieldAfterSlices ? 0 : maxMs),
    remainingUploadBytes: () => Number.POSITIVE_INFINITY,
    canPublish: () => true,
  };
}

test('StreamingPublicationScheduler orders lanes by priority, dynamic offset, and aging with starvation promotion', () => {
  let now = 0;
  const scheduler = new StreamingPublicationScheduler({
    agingIntervalMs: 250,
    starvationMs: 2000,
    clock: () => now,
  });
  const order = [];
  let urgent = false;
  scheduler.registerLane({
    key: 'high',
    basePriority: 0,
    hasWork: () => true,
    runSlice: () => { order.push('high'); return StreamingTaskResult.CONTINUE; },
  });
  scheduler.registerLane({
    key: 'low',
    basePriority: 20,
    priorityOffset: () => (urgent ? -30 : 0),
    hasWork: () => true,
    runSlice: ({ starved }) => { order.push(starved ? 'low:starved' : 'low'); return StreamingTaskResult.CONTINUE; },
  });

  // Frame 1: only 1 slice allowed -> high runs, low waits.
  scheduler.runFrame({ budget: createStubBudget({ yieldAfterSlices: 1 }) });
  assert.deepEqual(order, ['high']);

  // Dynamic priority offset elevates low above high immediately.
  urgent = true;
  scheduler.runFrame({ budget: createStubBudget({ yieldAfterSlices: 1 }) });
  assert.deepEqual(order, ['high', 'low']);
  urgent = false;

  // High continues getting turns at t=1000 while low waits since t=0.
  now = 1000;
  scheduler.runFrame({ budget: createStubBudget({ yieldAfterSlices: 1 }) });
  assert.deepEqual(order, ['high', 'low', 'high']);

  // Starvation promotion: low waits >= 2000 ms while high only waited 1100 ms -> low promoted even when budget would yield.
  now = 2100;
  scheduler.runFrame({ budget: createStubBudget({ yieldAfterSlices: 0 }) });
  assert.deepEqual(order, ['high', 'low', 'high', 'low:starved']);

  // After receiving its starved turn, its wait timer resets so the next frame does not treat it as starved.
  now = 2200;
  scheduler.runFrame({ budget: createStubBudget({ yieldAfterSlices: 0 }) });
  assert.deepEqual(order, ['high', 'low', 'high', 'low:starved']);
});

test('StreamingPublicationScheduler.resetWaitTimers prevents false starvation after tab pause and invalidateGeneration cancels one-shot tasks', () => {
  let now = 100;
  const scheduler = new StreamingPublicationScheduler({
    agingIntervalMs: 250,
    starvationMs: 2000,
    clock: () => now,
  });
  let cancelled = false;
  let ran = false;
  scheduler.registerLane({
    key: 'lane',
    basePriority: 10,
    hasWork: () => true,
    runSlice: () => { ran = true; return StreamingTaskResult.CONTINUE; },
  });
  scheduler.enqueue({
    key: 'oneshot',
    priority: 1,
    cancel: () => { cancelled = true; },
    runSlice: () => StreamingTaskResult.DONE,
  });

  // Prime waitingSince at t=100, then simulate a 10s hidden-tab pause.
  scheduler.runFrame({ budget: createStubBudget({ yieldAfterSlices: 0 }) });
  now = 10100;
  scheduler.resetWaitTimers();
  scheduler.runFrame({ budget: createStubBudget({ yieldAfterSlices: 0 }) });
  assert.equal(ran, false, 'hidden-tab wall time must not trigger starvation after resetWaitTimers');

  scheduler.invalidateGeneration();
  assert.equal(cancelled, true, 'invalidateGeneration cancels pending one-shot tasks');
});

test('TerrainCommitQueue.flush reports uploadBytes and respects shouldYield', () => {
  const queue = new TerrainCommitQueue({ maxCommitsPerFrame: 4, commitBudgetMs: 1000, now: () => 0 });
  for (let i = 0; i < 3; i += 1) {
    queue.enqueue(createTerrainCommitJob({
      slot: { slotIndex: i, token: 1, key: `${i}:0`, descriptor: { key: `${i}:0` } },
      page: {
        tilePixels: new Uint8Array(100),
        surfaceMaskPixels: new Uint8Array(50),
        heights: new Float32Array(25),
      },
      token: 1,
      priority: i,
    }));
  }
  const result = queue.flush(() => {}, null, { shouldYield: () => true });
  assert.equal(result.committed, 1, 'always allows first page before yielding');
  assert.equal(result.remaining, 2);
  assert.equal(result.uploadBytes, 250);
});

test('InfiniteTerrainView retains visible old chunk at its old position until replacement commits', async () => {
  const positionedAt = [];
  const view = Object.create(InfiniteTerrainView.prototype);
  Object.assign(view, {
    disposed: false,
    clock: 1,
    chunkSize: 8,
    chunkWorldSize: 16,
    worldStore: {
      tileSize: 2,
      renderPagesPreparedInWorker: false,
      requestChunk: () => new Promise(() => {}),
    },
    focusChunk: { chunkX: 0, chunkZ: 0 },
    focusVelocity: { x: 0, z: 0 },
    pendingFetches: new Set(),
    commitQueue: new TerrainCommitQueue(),
    floatingOrigin: { toRender: (x, z) => ({ x, z }) },
    positionSlot(slot) {
      const desc = slot.activeDescriptor ?? slot.descriptor;
      positionedAt.push(desc.key);
    },
  });

  const oldDesc = createTerrainChunkDescriptor({ chunkX: 0, chunkZ: 0, chunkSize: 8, tileSize: 2 });
  const newDesc = createTerrainChunkDescriptor({ chunkX: 3, chunkZ: 0, chunkSize: 8, tileSize: 2 });
  const slot = {
    slotIndex: 0,
    token: 1,
    key: oldDesc.key,
    descriptor: oldDesc,
    activeDescriptor: oldDesc,
    page: { revision: 1 },
    loading: false,
    mesh: { visible: true },
  };

  void view.assignSlot(slot, newDesc);
  assert.equal(slot.mesh.visible, true, 'old chunk remains visible while replacement loads');
  assert.equal(slot.descriptor.key, '3:0');
  assert.equal(slot.activeDescriptor.key, '0:0', 'active visual descriptor stays at the old chunk');
  assert.deepEqual(positionedAt, ['0:0'], 'slot mesh is not teleported to the new chunk position early');

  // Explicit retainVisible: false (e.g. world reset) hides the slot and clears activeDescriptor.
  void view.assignSlot(slot, newDesc, { retainVisible: false });
  assert.equal(slot.mesh.visible, false);
  assert.equal(slot.activeDescriptor, null);
});

test('StreamingBackpressure pauses predictive terrain prefetch and DeferredDrawWarmup under high watermark', () => {
  const bp = new StreamingBackpressure({ highWatermark: 4, lowWatermark: 2, criticalPriority: 1 });
  assert.equal(bp.update(3).active, false);
  assert.equal(bp.update(4).active, true);
  assert.equal(bp.shouldDefer(0), false, 'player-critical work is never deferred');
  assert.equal(bp.shouldDefer(1), false);
  assert.equal(bp.shouldDefer(2), true, 'speculative work is deferred under backpressure');
  assert.equal(bp.update(3).active, true, 'hysteresis holds until low watermark');
  const released = bp.update(2);
  assert.equal(released.active, false);
  assert.equal(released.released, true);

  // DeferredDrawWarmup pauses new speculative leases while still releasing finished ones.
  let releasedLease = false;
  let requested = 0;
  const warmup = new DeferredDrawWarmup({
    scene: { traverse() {} },
    preparation: {
      settings: { enabled: true },
      isMaterialReady: () => false,
      acquireInitialInstanceHandoff: () => { requested += 1; return null; },
      register: () => { requested += 1; },
    },
    families: ['trees'],
  });
  warmup.leases.set({}, { ready: () => true, release: () => { releasedLease = true; }, deadline: 1000 });
  warmup.queue.push({ parent: {}, userData: { deferInitialPreparation: true }, material: {} });
  warmup.update({ paused: true });
  assert.equal(releasedLease, true, 'completed lease is released even while paused');
  assert.equal(requested, 0, 'no new speculative warmup lease starts while paused');
});

test('Visibility reset clears FrameSlack history and velocity prediction ignores hidden-tab gaps', () => {
  let now = 0;
  const budget = new DeferredWorkBudget({
    enabled: true,
    targetFps: 144,
    reserveMs: 0.5,
    minimumMs: 0.25,
    maximumMs: 2,
  });
  budget.slack.now = () => now;
  budget.beginFrame();
  now += 50;
  budget.endFrame();
  assert.ok(budget.slack.fixedMs > 0);

  budget.resetTimingHistory();
  assert.equal(budget.slack.fixedMs, null);
  assert.equal(budget.slack.peakFixedMs, null);
  assert.equal(budget.pressure.ageMs, 0);

  const view = Object.create(InfiniteTerrainView.prototype);
  view.focusVelocity = { x: 0, z: 0 };
  view.chunkWorldSize = 128;
  view.calculateVelocity({ x: 0, z: 0 }, 1000);
  const moving = view.calculateVelocity({ x: 10, z: 0 }, 1500);
  assert.ok(moving.x > 0);
  // A >1s gap (e.g. hidden tab) zeroes velocity instead of extrapolating stale motion.
  const afterPause = view.calculateVelocity({ x: 20, z: 0 }, 5000);
  assert.equal(afterPause.x, 0);
  assert.equal(afterPause.z, 0);

  view.resetVelocityPrediction();
  assert.equal(view.lastFocus, null);
  assert.equal(view.lastFocusTimestamp, null);
});

test('LongAnimationFrameObserver degrades cleanly when unsupported and summarizes worst frames when supported', () => {
  const unsupported = new LongAnimationFrameObserver({ Observer: null });
  assert.equal(unsupported.supported, false);
  assert.equal(unsupported.start(), false);
  assert.equal(unsupported.summarize().count, 0);

  let callback = null;
  class FakePerformanceObserver {
    static supportedEntryTypes = ['long-animation-frame'];
    constructor(cb) { callback = cb; }
    observe() {}
    disconnect() { callback = null; }
  }
  const observer = new LongAnimationFrameObserver({ Observer: FakePerformanceObserver });
  assert.equal(observer.supported, true);
  assert.equal(observer.start(), true);
  callback({
    getEntries: () => [
      {
        startTime: 120.5,
        duration: 74.2,
        blockingDuration: 24.2,
        scripts: [
          { invoker: 'FrameRequestCallback', invokerType: 'callback', sourceURL: 'main.js', duration: 60.1 },
        ],
      },
    ],
  });
  const summary = observer.summarize();
  assert.equal(summary.supported, true);
  assert.equal(summary.count, 1);
  assert.equal(summary.maxDurationMs, 74.2);
  assert.equal(summary.entries.length, 1);
  assert.equal(summary.entries[0].scripts[0].sourceURL, 'main.js');
  observer.stop();
});


test('StreamingPublicationScheduler grants a bounded non-yielding slice to a starved lane when budget is exhausted', () => {
  let now = 0;
  const scheduler = new StreamingPublicationScheduler({
    agingIntervalMs: 250,
    starvationMs: 2000,
    clock: () => now,
  });
  let sliceCanWork = false;
  let grantedMs = 0;
  scheduler.registerLane({
    key: 'starved-lane',
    basePriority: 20,
    hasWork: () => true,
    runSlice: ({ shouldYield, starved, starvedBudgetMs }) => {
      if (starved) {
        sliceCanWork = !shouldYield();
        grantedMs = starvedBudgetMs;
      }
      return StreamingTaskResult.DONE;
    },
  });
  scheduler.runFrame({ budget: createStubBudget({ yieldAfterSlices: 0 }) });
  now = 2100;
  scheduler.runFrame({ budget: createStubBudget({ yieldAfterSlices: 0 }) });
  assert.equal(sliceCanWork, true, 'starved lane receives a non-yielding slice');
  assert.ok(grantedMs > 0, 'starved lane receives a positive starvedBudgetMs');
});

test('DeferredWorkBudget.backpressureActive respects warmup and pumps gated workers on warmup entry', () => {
  const budget = new DeferredWorkBudget({
    enabled: true,
    targetFps: 144,
    reserveMs: 0.5,
    minimumMs: 0.25,
    maximumMs: 2,
    preparedHighWatermark: 2,
    preparedLowWatermark: 1,
  });
  let pumps = 0;
  budget.attachWorkerClient({
    setBackpressureGate() {},
    pump() { pumps += 1; },
  });
  budget.backpressure.update(2);
  assert.equal(budget.backpressureActive, true);
  budget.setWarmup(true);
  assert.equal(budget.backpressureActive, false, 'warmup lifts backpressure');
  assert.equal(pumps, 1, 'entering warmup pumps deferred worker jobs');
  budget.setWarmup(false);
  assert.equal(budget.backpressureActive, true);
});
