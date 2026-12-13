import assert from 'node:assert/strict';
import test from 'node:test';

import { DeferredWorkBudget } from '../src/editor/performance/DeferredWorkBudget.js';
import {
  StreamingPublicationScheduler,
  StreamingTaskResult,
} from '../src/editor/performance/StreamingPublicationScheduler.js';
import { StylizedBuildQueue } from '../src/editor/stylized/StylizedBuildQueue.js';
import { StreamingBackpressure, countPreparedBacklog } from '../src/editor/performance/StreamingBackpressure.js';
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

test('countPreparedBacklog counts completed placement pages, not worker-blocked pending requests or manifest queues', () => {
  const surface = {
    preparedPlacement: {
      pending: new Map(Array.from({ length: 20 }, (_, i) => [`${i}:0`, {}])),
      completed: [{}, {}, {}],
      completedHead: 1,
    },
    treeView: { manifestStore: { queue: { size: 15 } } },
    rockView: { manifestStore: { queue: { size: 18 } } },
  };
  assert.equal(countPreparedBacklog(surface), 2, 'only the 2 un-flushed completed placement pages count toward main-thread backlog');
});

test('build jobs waiting on placement pages do not hold backpressure on the pages they wait for', () => {
  const flowerBuildQueue = new StylizedBuildQueue({ buildsPerFrame: 1, budgetMs: 1000 });
  let pagesReady = false;
  const enqueueAll = () => { for (let i = 0; i < 40; i += 1) flowerBuildQueue.enqueue({ key: `flower:${i}` }); };
  enqueueAll();
  const surface = { flowerBuildQueue };
  assert.equal(countPreparedBacklog(surface), 40, 'unvisited jobs count as ready work');
  for (let frame = 0; frame < 5; frame += 1) {
    flowerBuildQueue.flush(() => pagesReady);
    enqueueAll(); // the view re-enqueues a slot whose rebuild is still pending
  }
  assert.equal(flowerBuildQueue.size, 40);
  assert.ok(flowerBuildQueue.readySize < 32, `waiting jobs left ${flowerBuildQueue.readySize} ready`);
  const gate = new StreamingBackpressure();
  for (let i = 0; i < 64; i += 1) {
    flowerBuildQueue.flush(() => false);
    enqueueAll();
  }
  assert.equal(gate.update(countPreparedBacklog(surface)).active, false, 'waiting jobs must not activate backpressure');
  pagesReady = true;
  let builtKey = null;
  flowerBuildQueue.flush((job) => { builtKey = job.key; return pagesReady; });
  assert.equal(flowerBuildQueue.size, 39);
  const readyBefore = flowerBuildQueue.readySize;
  flowerBuildQueue.enqueue({ key: builtKey });
  assert.equal(flowerBuildQueue.readySize, readyBefore + 1, 'a completed key is no longer waiting');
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

test('WorldChunkWorkerClient.reprioritize immediately pumps a job promoted above backpressure gate', async () => {
  const { WorldChunkWorkerClient } = await import('../src/editor/world/WorldChunkWorkerClient.js');
  const dispatched = [];
  const fakeWorker = {
    addEventListener() {},
    postMessage(payload) { dispatched.push(payload); },
    terminate() {},
  };
  const OriginalWorker = globalThis.Worker;
  globalThis.Worker = function FakeWorker() { return fakeWorker; };
  try {
    const client = new WorldChunkWorkerClient({
      chunkSize: 64,
      generator: { toMetadata: () => ({ seed: 1, chunkSize: 64 }) },
      workerCount: 1,
      maxInFlightPerWorker: 2,
    });
    client.setBackpressureGate((job) => job.priority > 1);

    const requestPromise = client.request(3, 4, { priority: 3 });
    assert.equal(dispatched.length, 0, 'speculative job waits while backpressure is active');

    assert.equal(client.reprioritize(3, 4, 0), true);
    assert.equal(dispatched.length, 1, 'promoting job to player-critical immediately pumps worker');
    assert.equal(dispatched[0].request.chunkX, 3);
    assert.equal(dispatched[0].request.chunkZ, 4);

    client.dispose();
    await Promise.allSettled([requestPromise]);
  } finally {
    globalThis.Worker = OriginalWorker;
  }
});

test('StreamedDrawPreparation.flushBudgeted honors starved slices when budget would otherwise yield', async () => {
  const { StreamedDrawPreparation } = await import('../src/render/preparation/StreamedDrawPreparation.js');
  let flushed = 0;
  let receivedShouldYield = null;
  const stub = {
    reservation: null,
    releaseUpload: null,
    uploadSliceBytes: 1024,
    flush(camera, shouldYield) {
      flushed += 1;
      receivedShouldYield = shouldYield;
    },
  };
  const yieldingBudget = {
    remainingUploadBytes: () => 4096,
    shouldYield: () => true,
    tryRun() { throw new Error('starved slice must bypass tryRun'); },
    run(work) { return work(); },
  };
  const starvedYield = () => false;
  StreamedDrawPreparation.prototype.flushBudgeted.call(stub, {}, yieldingBudget, {
    starved: true,
    shouldYield: starvedYield,
  });
  assert.equal(flushed, 1);
  assert.equal(receivedShouldYield, starvedYield);
});


test('StreamingPublicationScheduler skips upload-heavy lane when upload budget is full so CPU-only lane can progress', () => {
  const scheduler = new StreamingPublicationScheduler({ clock: () => 0 });
  const ran = [];
  let remainingUploadBytes = 1000;
  const budget = {
    shouldYield: () => false,
    run: (fn) => fn(),
    available: (maxMs) => maxMs,
    canPublish: (bytes) => bytes <= remainingUploadBytes,
  };

  scheduler.registerLane({
    key: 'first-upload',
    basePriority: 0,
    estimatedUploadBytes: 800,
    hasWork: () => true,
    runSlice: () => { ran.push('first-upload'); remainingUploadBytes -= 800; return StreamingTaskResult.DONE; },
  });
  scheduler.registerLane({
    key: 'second-upload',
    basePriority: 5,
    estimatedUploadBytes: 500,
    hasWork: () => true,
    runSlice: () => { ran.push('second-upload'); return StreamingTaskResult.DONE; },
  });
  scheduler.registerLane({
    key: 'cpu-only',
    basePriority: 10,
    estimatedUploadBytes: 0,
    hasWork: () => true,
    runSlice: () => { ran.push('cpu-only'); return StreamingTaskResult.DONE; },
  });

  const stats = scheduler.runFrame({ budget });
  assert.deepEqual(ran, ['first-upload', 'cpu-only']);
  assert.equal(stats.skippedByUploadBudget, 1);

  // Idle frame returns the shared zero-allocation stats object.
  scheduler.unregisterLane('first-upload');
  scheduler.unregisterLane('second-upload');
  scheduler.unregisterLane('cpu-only');
  const idleA = scheduler.runFrame({ budget });
  const idleB = scheduler.runFrame({ budget });
  assert.equal(idleA, idleB);
  assert.equal(idleA.queued, 0);
});

test('TerrainCommitQueue.reprioritize reorders queued pages on 180-degree heading reversal and peekUploadBytes reads next job', () => {
  const queue = new TerrainCommitQueue({ maxCommitsPerFrame: 1, commitBudgetMs: 1000, now: () => 0 });
  const east = { slotIndex: 0, token: 1, key: '1:0', descriptor: { key: '1:0', chunkX: 1, chunkZ: 0 } };
  const west = { slotIndex: 1, token: 1, key: '-1:0', descriptor: { key: '-1:0', chunkX: -1, chunkZ: 0 } };
  const pageA = { tilePixels: new Uint8Array(64), surfaceMaskPixels: new Uint8Array(32), heights: new Float32Array(16) };
  const pageB = { tilePixels: new Uint8Array(128), surfaceMaskPixels: new Uint8Array(64), heights: new Float32Array(16) };

  // Initially moving east: east (+1,0) has lower priority (higher urgency) than west (-1,0).
  queue.enqueue(createTerrainCommitJob({ slot: east, page: pageA, token: 1, priority: 9 }));
  queue.enqueue(createTerrainCommitJob({ slot: west, page: pageB, token: 1, priority: 11 }));
  assert.equal(queue.peekUploadBytes(), 64 + 32 + 64);

  // Reverse heading to west: reprioritize puts west at the head of the heap.
  const updated = queue.reprioritize((job) => (job.slot.descriptor.chunkX < 0 ? 9 : 11));
  assert.equal(updated, 2);
  assert.equal(queue.peekUploadBytes(), 128 + 64 + 64);

  const committed = [];
  queue.flush((job) => committed.push(job.slot.key));
  assert.deepEqual(committed, ['-1:0']);
});


test('StreamingPublicationScheduler records per-lane CPU stats and total cpuMs', () => {
  let now = 0;
  const scheduler = new StreamingPublicationScheduler({ clock: () => now });
  const budget = {
    shouldYield: () => false,
    run: (fn) => fn(),
    available: (maxMs) => maxMs,
    canPublish: () => true,
  };
  scheduler.registerLane({
    key: 'terrain-commits',
    kind: 'terrain',
    basePriority: 0,
    hasWork: () => true,
    runSlice: () => { now += 1.25; return StreamingTaskResult.DONE; },
  });
  scheduler.registerLane({
    key: 'minimap',
    kind: 'ui',
    basePriority: 30,
    hasWork: () => true,
    runSlice: () => { now += 0.5; return StreamingTaskResult.DONE; },
  });

  const frame = scheduler.runFrame({ budget });
  assert.equal(frame.cpuMs, 1.75);
  const laneStats = scheduler.getLaneStats();
  assert.equal(laneStats['terrain-commits'].runs, 1);
  assert.equal(laneStats['terrain-commits'].totalCpuMs, 1.25);
  assert.equal(laneStats['terrain-commits'].maxSliceMs, 1.25);
  assert.equal(laneStats.minimap.runs, 1);
  assert.equal(laneStats.minimap.totalCpuMs, 0.5);
});

test('WorldChunkWorkerClient.reprioritizeQueuedChunks reorders queued chunk jobs and pump avoids false deferrals when busy', async () => {
  const { WorldChunkWorkerClient } = await import('../src/editor/world/WorldChunkWorkerClient.js');
  const { PerfCounters } = await import('../src/editor/performance/qa/PerfCounters.js');

  const client = Object.create(WorldChunkWorkerClient.prototype);
  const { WorkerPriorityQueue } = await import('../src/editor/world/WorkerPriorityQueue.js');
  Object.assign(client, {
    disposed: false,
    settlementLane: false,
    workers: [{ postMessage() {} }],
    inFlight: [1], // worker is already busy
    maxInFlightPerWorker: 1,
    queue: new WorkerPriorityQueue(),
    queuedByKey: new Map(),
    pending: new Map(),
    backpressureGate: () => true,
    publishQueueCounters() {},
  });

  const far = { id: 1, key: '3:0', priority: 1, request: { chunkX: 3, chunkZ: 0 }, resolve() {}, reject() {} };
  const near = { id: 2, key: '0:0', priority: 3, request: { chunkX: 0, chunkZ: 0 }, resolve() {}, reject() {} };
  const settlement = { id: 3, key: 'settlement:1', priority: 5, request: { settlementPlanId: 1 }, resolve() {}, reject() {} };
  for (const job of [far, near, settlement]) {
    client.queue.push(job);
    client.queuedByKey.set(job.key, job);
  }

  const deferralsBefore = PerfCounters.get('streamingBackpressureDeferrals');
  const updated = client.reprioritizeQueuedChunks((cx, cz) => Math.abs(cx) + Math.abs(cz));
  assert.equal(updated, 2, 'only terrain chunk jobs are reprioritized');
  assert.equal(client.queue.peek().key, '0:0', 'nearest chunk is now at head of worker queue');
  assert.equal(settlement.priority, 5, 'non-chunk jobs keep their original priority');
  assert.equal(
    PerfCounters.get('streamingBackpressureDeferrals'),
    deferralsBefore,
    'saturated workers do not falsely increment backpressure deferrals',
  );
});

test('TerrainCommitQueue.peekUploadBytes prunes stale top jobs and returns the next current job bytes', () => {
  const queue = new TerrainCommitQueue({ maxCommitsPerFrame: 2, commitBudgetMs: 100, now: () => 0 });
  const staleSlot = { slotIndex: 0, token: 2, key: '0:0', descriptor: { key: '0:0' } };
  const freshSlot = { slotIndex: 1, token: 1, key: '1:0', descriptor: { key: '1:0' } };
  const hugeStalePage = { tilePixels: new Uint8Array(1024 * 1024) };
  const smallFreshPage = { tilePixels: new Uint8Array(512) };

  queue.enqueue(createTerrainCommitJob({ slot: staleSlot, page: hugeStalePage, token: 1, priority: 0 }));
  queue.enqueue(createTerrainCommitJob({ slot: freshSlot, page: smallFreshPage, token: 1, priority: 5 }));

  const bytes = queue.peekUploadBytes((job) => job.slot.token === job.token);
  assert.equal(bytes, 512, 'stale top entry is pruned instead of reporting phantom upload bytes');
  assert.equal(queue.size, 1, 'pruned stale entry is removed from queue size');
});

test('StreamingPublicationScheduler resets wait timer for resumable one-shot tasks and reuses active frameStats', () => {
  let now = 0;
  const scheduler = new StreamingPublicationScheduler({ starvationMs: 2000, clock: () => now });
  const starvedFlags = [];
  scheduler.enqueue({
    key: 'resumable',
    priority: 10,
    runSlice: ({ starved }) => {
      starvedFlags.push(starved);
      return starvedFlags.length >= 2 ? StreamingTaskResult.DONE : StreamingTaskResult.CONTINUE;
    },
  });

  // After 2100ms, the resumable task gets a starved turn and returns CONTINUE.
  now = 2100;
  const stats1 = scheduler.runFrame({ budget: createStubBudget({ yieldAfterSlices: 0 }) });
  assert.deepEqual(starvedFlags, [true]);
  assert.equal(stats1.starvedRuns, 1);

  // 100ms later, because its wait timer reset on CONTINUE, it is no longer starved.
  now = 2200;
  const stats2 = scheduler.runFrame({ budget: createStubBudget({ yieldAfterSlices: 0 }) });
  assert.deepEqual(starvedFlags, [true], 'resumable task is not permanently starved after receiving a turn');
  assert.equal(stats2.starvedRuns, 0);
  assert.equal(stats1, stats2, 'active frameStats object is reused without per-frame allocation');
});

test('a lane holding a frame reservation runs every frame though the reservation exhausted shouldYield', () => {
  // Regression: draw preparation reserved its turn at frame start, the debit made shouldYield
  // true, and the scheduler stopped before the owner, so it ran only when starved (1 per 2 s).
  let now = 0;
  const scheduler = new StreamingPublicationScheduler({ starvationMs: 2000, clock: () => now });
  const order = [];
  scheduler.registerLane({ key: 'terrain', basePriority: 0, runSlice: () => { order.push('terrain'); return StreamingTaskResult.CONTINUE; } });
  scheduler.registerLane({
    key: 'draws', basePriority: 5, holdsReservation: () => true,
    runSlice: () => { order.push('draws'); return StreamingTaskResult.CONTINUE; },
  });
  for (let frame = 0; frame < 3; frame += 1) {
    scheduler.runFrame({ budget: createStubBudget({ yieldAfterSlices: 0 }) });
    now += 16;
  }
  assert.deepEqual(order, ['draws', 'draws', 'draws']);
});

test('stale publication tasks cancel their resources without running', () => {
  const scheduler = new StreamingPublicationScheduler({ clock: () => 0 });
  let cancelled = 0;
  scheduler.enqueue({ key: 'stale', isCurrent: () => false, cancel: () => cancelled++,
    runSlice: () => assert.fail('stale task ran') });
  scheduler.runFrame({ budget: createStubBudget() });
  assert.equal(cancelled, 1);
  assert.equal(scheduler.tasks.size, 0);
});

test('completing a publication task does not delete a replacement enqueued during its slice', () => {
  const scheduler = new StreamingPublicationScheduler({ clock: () => 0 });
  let ran = 0;
  scheduler.enqueue({ key: 'same', runSlice: () => {
    scheduler.enqueue({ key: 'same', runSlice: () => { ran++; return StreamingTaskResult.DONE; } });
    return StreamingTaskResult.DONE;
  } });
  scheduler.runFrame({ budget: createStubBudget() });
  assert.equal(scheduler.tasks.size, 1);
  assert.equal(ran, 0);
  scheduler.runFrame({ budget: createStubBudget() });
  assert.equal(ran, 1);
  assert.equal(scheduler.tasks.size, 0);
});

test('a lane removed by earlier work in the same frame cannot publish stale resources', () => {
  const scheduler = new StreamingPublicationScheduler({ clock: () => 0 });
  scheduler.registerLane({ key: 'remove', basePriority: 0, runSlice: () => {
    scheduler.unregisterLane('removed');
    return StreamingTaskResult.DONE;
  } });
  scheduler.registerLane({ key: 'removed', basePriority: 1, runSlice: () => assert.fail('removed lane ran') });
  assert.equal(scheduler.runFrame({ budget: createStubBudget() }).slices, 1);
});
