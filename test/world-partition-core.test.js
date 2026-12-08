import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CELL_STATE,
  CellManifest,
  CellRecord,
  HlodProxyCoordinator,
  ObjectCellProvider,
  PREDICTION_POLICY,
  PRIORITY_TIER,
  ResourceRefCache,
  STREAMING_SOURCE_TYPE,
  SettlementCellProvider,
  StreamingMetrics,
  StreamingScheduler,
  StreamingSourceTracker,
  TASK_STAGE,
  TerrainCellProvider,
  WorldPartitionManager,
  computeDesiredResidency,
  computeLookaheadSeconds,
  computeTimeToArrival,
  createEntityRef,
  parseEntityRef,
  parsePartitionCellKey,
  partitionCellBounds,
  partitionCellKey,
  resolveWorldPartitionConfig,
  validateWorldPartitionConfig,
  worldToPartitionCell,
} from '../src/world-partition/index.js';

test('worldToPartitionCell uses mathematical floor for positive and negative coordinates', () => {
  const cases = [
    [1, 0],
    [63, 0],
    [64, 1],
    [-1, -1],
    [-64, -1],
    [-65, -2],
  ];
  for (const [x, expectedCx] of cases) {
    const cell = worldToPartitionCell(x, 0, 64, { invertZ: false });
    assert.equal(cell.cx, expectedCx, `x=${x} should floor to ${expectedCx}`);
    assert.equal(cell.cz, 0);
  }
  assert.equal(partitionCellKey(-0, -0), '0:0');
  assert.deepEqual(parsePartitionCellKey('-15:27'), { cx: -15, cz: 27 });
});

test('CellRecord enforces lifecycle state machine and exponential backoff on failure', () => {
  const cell = new CellRecord(2, -3, 128);
  assert.equal(cell.state, CELL_STATE.UNLOADED);
  assert.equal(cell.proxyVisible, true);

  cell.transition(CELL_STATE.REQUESTED, 100);
  assert.equal(cell.generation, 1);
  cell.transition(CELL_STATE.GENERATING_LOADING, 110);
  cell.transition(CELL_STATE.CPU_READY, 150);
  cell.transition(CELL_STATE.GPU_READY, 170);
  assert.equal(cell.proxyVisible, true);
  cell.transition(CELL_STATE.ACTIVE, 180);
  assert.equal(cell.proxyVisible, false);

  cell.transition(CELL_STATE.RETAINED, 500);
  cell.transition(CELL_STATE.ACTIVE, 600);
  assert.equal(cell.state, CELL_STATE.ACTIVE);

  // Invalid jump UNLOADED -> ACTIVE must throw
  const fresh = new CellRecord(0, 0, 128);
  assert.throws(() => fresh.transition(CELL_STATE.ACTIVE, 100));

  // Failure backoff
  fresh.transition(CELL_STATE.REQUESTED, 100);
  fresh.markFailed(new Error('network'), 200, { baseDelayMs: 500, maxDelayMs: 4000 });
  assert.equal(fresh.state, CELL_STATE.FAILED);
  assert.equal(fresh.proxyVisible, true);
  assert.equal(fresh.canRetry(699), false);
  assert.equal(fresh.canRetry(700), true);
  fresh.markFailed(new Error('network2'), 700, { baseDelayMs: 500, maxDelayMs: 4000 });
  assert.equal(fresh.nextRetryAt, 1700);
});

test('computeLookaheadSeconds adapts to p95 latency and scales lead distance with speed', () => {
  const cfg = {
    enabled: true,
    policy: PREDICTION_POLICY.LATENCY_ADAPTIVE,
    minLookaheadSeconds: 0.5,
    maxLookaheadSeconds: 4.0,
    safetyMarginSeconds: 0.35,
  };
  // p95 = 0.9s + 0.35s margin = 1.25s
  assert.ok(Math.abs(computeLookaheadSeconds(0.9, cfg) - 1.25) < 1e-6);
  // Clamped to min/max
  assert.equal(computeLookaheadSeconds(0.05, cfg), 0.5);
  assert.equal(computeLookaheadSeconds(10.0, cfg), 4.0);
  // Radius-only policy returns 0
  assert.equal(computeLookaheadSeconds(0.9, { ...cfg, policy: PREDICTION_POLICY.RADIUS_ONLY }), 0);

  // Speed-dependent lead: 9 m/s vs 40 m/s
  const slowSource = {
    id: 'p',
    type: STREAMING_SOURCE_TYPE.PLAYER,
    worldPosition: { x: 0, z: 0 },
    velocity: { x: 9, z: 0 },
    acceleration: { x: 0, z: 0 },
    forward: { x: 1, z: 0 },
    safetyRadius: 1,
    priority: 1,
  };
  const fastSource = { ...slowSource, id: 'f', velocity: { x: 40, z: 0 } };
  const slowSet = computeDesiredResidency({
    sources: [slowSource],
    cellSizeMeters: 64,
    p95ReadinessSeconds: 0.9,
    predictionConfig: cfg,
    invertZ: false,
  });
  const fastSet = computeDesiredResidency({
    sources: [fastSource],
    cellSizeMeters: 64,
    p95ReadinessSeconds: 0.9,
    predictionConfig: cfg,
    invertZ: false,
  });
  const maxCxSlow = Math.max(...slowSet.candidates.map((c) => c.cx));
  const maxCxFast = Math.max(...fastSet.candidates.map((c) => c.cx));
  assert.ok(maxCxFast >= maxCxSlow, 'faster movement should extend forward corridor');
});

test('computeTimeToArrival returns finite TTA when approaching and Infinity when receding', () => {
  const bounds = partitionCellBounds(2, 0, 64, { invertZ: false }); // [128..192]
  const approaching = { worldPosition: { x: 28, z: 32 }, velocity: { x: 10, z: 0 } };
  const receding = { worldPosition: { x: 28, z: 32 }, velocity: { x: -10, z: 0 } };
  assert.ok(Math.abs(computeTimeToArrival(approaching, bounds) - 10) < 1e-6);
  assert.equal(computeTimeToArrival(receding, bounds), Number.POSITIVE_INFINITY);
});

test('StreamingSourceTracker resets motion history on visibility restore and keeps camera safetyRadius at 0', () => {
  const tracker = new StreamingSourceTracker();
  tracker.upsert({ id: 'player', type: STREAMING_SOURCE_TYPE.PLAYER, worldPosition: { x: 0, z: 0 } }, 0);
  tracker.upsert({ id: 'player', type: STREAMING_SOURCE_TYPE.PLAYER, worldPosition: { x: 10, z: 0 } }, 1000);
  assert.ok(tracker.get('player').velocity.x > 0);

  const cam = tracker.upsert({
    id: 'cam',
    type: STREAMING_SOURCE_TYPE.CAMERA,
    worldPosition: { x: 50, z: 50 },
    forward: { x: -1, z: 0 },
  }, 1000);
  assert.equal(cam.safetyRadius, 0);

  tracker.resetMotionHistory(5000);
  assert.equal(tracker.get('player').velocity.x, 0);
  assert.equal(tracker.get('player').acceleration.x, 0);
});

test('StreamingScheduler enforces priority tiers, GPU commit caps, and stale generation rejection', async () => {
  let clock = 0;
  let currentGen = 1;
  const metrics = new StreamingMetrics();
  const scheduler = new StreamingScheduler({
    config: {
      mainThreadBudgetMs: 2.0,
      maxGpuCommitsPerFrame: 1,
      workerConcurrency: 2,
      reservedCriticalWorkerSlots: 1,
    },
    getCurrentGeneration: () => currentGen,
    metrics,
    now: () => clock,
  });

  const executed = [];
  scheduler.enqueue({
    cellKey: '0:0',
    providerId: 't',
    generation: 1,
    stage: TASK_STAGE.GPU_UPLOAD,
    priorityTier: PRIORITY_TIER.PREDICTED,
    score: 100,
    run: () => { executed.push('predicted'); clock += 0.3; },
  });
  scheduler.enqueue({
    cellKey: '1:0',
    providerId: 't',
    generation: 1,
    stage: TASK_STAGE.GPU_UPLOAD,
    priorityTier: PRIORITY_TIER.CRITICAL,
    score: 1000,
    run: () => { executed.push('critical'); clock += 0.3; },
  });
  // Stale generation task
  scheduler.enqueue({
    cellKey: '2:0',
    providerId: 't',
    generation: 0,
    stage: TASK_STAGE.ACTIVATE,
    priorityTier: PRIORITY_TIER.CRITICAL,
    score: 2000,
    run: () => { executed.push('stale'); },
  });

  const frame1 = scheduler.update();
  assert.deepEqual(executed, ['critical']);
  assert.equal(frame1.gpuCommits, 1);
  assert.equal(frame1.rejectedStale, 1);
  assert.equal(metrics.staleResultRejectedCount, 1);

  // Next frame executes the deferred predicted GPU upload
  const frame2 = scheduler.update();
  assert.deepEqual(executed, ['critical', 'predicted']);
  assert.equal(frame2.gpuCommits, 1);
});

test('ResourceRefCache ref-counts shared assets and never disposes while referenced or pinned', () => {
  let disposedCount = 0;
  let clock = 100;
  const cache = new ResourceRefCache({ maxCacheBytes: 100, now: () => ++clock });
  const fakeAsset = { dispose: () => { disposedCount += 1; } };

  cache.acquire('glb:oak', { resource: fakeAsset, bytes: 80 });
  cache.acquire('glb:oak', { resource: fakeAsset, bytes: 80 });
  assert.equal(cache.refCount('glb:oak'), 2);

  cache.release('glb:oak');
  assert.equal(cache.refCount('glb:oak'), 1);
  assert.equal(cache.evictUnused({ targetBytes: 0 }), 0);
  assert.equal(disposedCount, 0);

  cache.pin('glb:oak');
  cache.release('glb:oak');
  assert.equal(cache.refCount('glb:oak'), 0);
  assert.equal(cache.evictUnused({ targetBytes: 0 }), 0);

  cache.unpin('glb:oak');
  assert.equal(cache.evictUnused({ targetBytes: 0 }), 1);
  assert.equal(disposedCount, 1);
});

test('HlodProxyCoordinator and SettlementCellProvider preserve atomic handoff and canonical identity', async () => {
  const hlod = new HlodProxyCoordinator();
  const manager = new WorldPartitionManager({
    cellSizeMeters: 64,
    invertZ: false,
    hlodCoordinator: hlod,
  });

  const canonicalSettlement = { id: 'burg-148', population: 4200, faction: 'Ironpeak' };
  const ref = manager.entityIndex.registerSettlement('burg-148', canonicalSettlement, ['0:0', '1:0', '0:1', '1:1']);
  assert.equal(ref, createEntityRef('settlement', 'burg-148'));
  assert.deepEqual(parseEntityRef(ref), { kind: 'settlement', id: 'burg-148' });

  const manifest = new CellManifest(0, 0);
  manifest.addSettlementFragment('burg-148');
  assert.ok(manifest.settlementRefs.has('settlement:burg-148'));

  const settlementProvider = new SettlementCellProvider();
  const objectProvider = new ObjectCellProvider({ chunkSize: 64 });
  manager.registerProvider(settlementProvider);
  manager.registerProvider(objectProvider);

  manager.upsertSource({
    id: 'player',
    type: STREAMING_SOURCE_TYPE.PLAYER,
    worldPosition: { x: 32, z: 32 },
    safetyRadius: 1,
  }, 100);

  // Pump frames until cells activate
  for (let i = 0; i < 12; i += 1) {
    manager.update({ now: 100 + i * 16, maxGpuCommits: 4 });
    await Promise.resolve();
  }

  assert.equal(hlod.verifyNoHoles(), true);
  assert.ok(settlementProvider.activeFragmentCount('burg-148') >= 1);
  // Authoritative state remains single canonical object
  assert.equal(manager.entityIndex.getSettlement('burg-148'), canonicalSettlement);

  // Move far away and expire retention
  manager.upsertSource({
    id: 'player',
    type: STREAMING_SOURCE_TYPE.PLAYER,
    worldPosition: { x: 5000, z: 5000 },
    safetyRadius: 0,
  }, 500);
  manager.update({ now: 500, maxGpuCommits: 4 });
  manager.update({ now: 5000, maxGpuCommits: 4 });

  assert.equal(hlod.verifyNoHoles(), true);
  assert.equal(hlod.isProxyVisible('0:0'), true);
  assert.equal(settlementProvider.activeFragmentCount('burg-148'), 0);
  // Authoritative settlement still exists unchanged after visual eviction
  assert.equal(manager.entityIndex.getSettlement('burg-148').population, 4200);
  manager.dispose();
});

test('WorldPartitionConfig resolves defaults and rejects invalid bounds', () => {
  const resolved = resolveWorldPartitionConfig(null, {
    loadRadius: 2,
    unloadRadius: 3,
    maxResidentChunks: 49,
    maxCpuChunks: 81,
    prefetchSeconds: 1.5,
  });
  validateWorldPartitionConfig(resolved);
  assert.equal(resolved.residency.safetyRadiusCells, 2);
  assert.equal(resolved.prediction.fixedLeadSeconds, 1.5);

  const bad = {
    ...resolved,
    residency: { ...resolved.residency, retentionRadiusCells: 1 },
  };
  assert.throws(() => validateWorldPartitionConfig(bad));
});

test('providers never underflow ResourceRefCache on pre-GPU eviction and ObjectCellProvider uses definitionKey', async () => {
  const cache = new ResourceRefCache();
  const mockObjectMap = {
    queryBounds: () => [
      { id: 1, definitionKey: 'cottage' },
      { id: 2, definitionKey: 'cottage' },
    ],
  };
  const provider = new ObjectCellProvider({ objectMap: mockObjectMap, resourceCache: cache, chunkSize: 64 });
  const cellA = new CellRecord(0, 0, 64, { invertZ: false });
  const cellB = new CellRecord(1, 0, 64, { invertZ: false });

  const resA = await provider.loadCell(cellA);
  assert.deepEqual(resA.payload.assetIds, ['object-model:cottage']);
  provider.uploadToGpu(cellA, resA.payload);
  provider.activateCell(cellA, resA.payload);
  assert.equal(cache.refCount('object-model:cottage'), 1);

  // Cell B loads on CPU but is evicted BEFORE uploadToGpu() runs
  const resB = await provider.loadCell(cellB);
  provider.evictCell(cellB, resB.payload);
  assert.equal(cache.refCount('object-model:cottage'), 1, 'pre-GPU eviction must not decrement another cell refCount');

  // Evicting Cell A drops refCount to 0 cleanly
  provider.evictCell(cellA, resA.payload);
  assert.equal(cache.refCount('object-model:cottage'), 0);
});

test('GPU_READY waiting for budget does not double-enqueue ACTIVATE or report duplicate generations', async () => {
  const manager = new WorldPartitionManager({ cellSizeMeters: 64, invertZ: false });
  manager.upsertSource({
    id: 'player',
    type: STREAMING_SOURCE_TYPE.PLAYER,
    worldPosition: { x: 32, z: 32 },
    safetyRadius: 0,
  }, 0);

  // Frame 1: dispatch worker
  manager.update({ now: 0, maxGpuCommits: 1 });
  await Promise.resolve();
  // Frame 2: run GPU_UPLOAD (schedules ACTIVATE) with 0 extra budget for ACTIVATE? Even with tight budget:
  manager.update({ now: 16, budgetMs: 0, maxGpuCommits: 1 });
  // Frame 3: still 0 budget -> must NOT falsely count mainThreadBudgetOverruns or duplicateGenerationCount
  manager.update({ now: 32, budgetMs: 0, maxGpuCommits: 1 });
  assert.equal(manager.metrics.mainThreadBudgetOverruns, 0);
  assert.equal(manager.metrics.duplicateGenerationCount, 0);

  // Frame 4: allow execution to finish cleanly
  manager.update({ now: 48, budgetMs: 5, maxGpuCommits: 4 });
  assert.equal(manager.getCell(0, 0)?.state, CELL_STATE.ACTIVE);
  assert.equal(manager.metrics.duplicateGenerationCount, 0);
  manager.dispose();
});

test('expired teleport source resolves waiter instead of hanging, and evicted cells are pruned from cells map', async () => {
  const manager = new WorldPartitionManager({
    cellSizeMeters: 64,
    invertZ: false,
    config: { residency: { safetyRadiusCells: 0, retentionRadiusCells: 0, retentionMs: 50 } },
  });
  // Provider that never resolves so teleport expires before cells become ready
  manager.registerProvider({
    id: 'slow',
    loadCell: () => new Promise(() => {}),
  });

  const tp = manager.createTeleportSource({ x: 32, z: 32 }, { safetyRadius: 0, ttlMs: 100, now: 0 });
  const waitPromise = tp.waitForReady();
  manager.update({ now: 10 });
  assert.equal(manager.cells.size, 1);

  // Advance past TTL: source expires -> waiter resolves with expired: true and cell is evicted & pruned
  manager.update({ now: 200 });
  const outcome = await waitPromise;
  assert.equal(outcome.cancelled, true);
  assert.equal(outcome.expired, true);
  assert.equal(manager.cells.size, 0, 'evicted unloaded cells must be deleted from manager.cells');
  manager.dispose();
});

test('TerrainCellProvider does not cancel chunks owned by InfiniteTerrainView slots', () => {
  let cancelled = 0;
  const provider = new TerrainCellProvider({
    worldStore: { cancelChunk: () => { cancelled += 1; } },
    terrainView: { slots: [{ key: '0:0' }] },
  });
  provider.evictCell(new CellRecord(0, 0, 64, { invertZ: false }));
  assert.equal(cancelled, 0);
  provider.evictCell(new CellRecord(1, 0, 64, { invertZ: false }));
  assert.equal(cancelled, 1);
});

test('stale in-flight worker does not block a fresh generation request for the same cell', async () => {
  let gen = 1;
  let releaseOldWorker;
  const metrics = new StreamingMetrics();
  const scheduler = new StreamingScheduler({
    config: { workerConcurrency: 2, reservedCriticalWorkerSlots: 0 },
    getCurrentGeneration: () => gen,
    metrics,
  });

  scheduler.enqueue({
    cellKey: '0:0',
    providerId: 'terrain',
    generation: 1,
    stage: TASK_STAGE.WORKER_DISPATCH,
    priorityTier: PRIORITY_TIER.CRITICAL,
    run: () => new Promise((resolve) => { releaseOldWorker = resolve; }),
  });
  scheduler.dispatchWorkers();
  await Promise.resolve();
  assert.equal(scheduler.workerInFlightCount, 1);

  // Cell was evicted & re-requested with generation 3 while gen 1 worker is still in flight
  gen = 3;
  const accepted = scheduler.enqueue({
    cellKey: '0:0',
    providerId: 'terrain',
    generation: 3,
    stage: TASK_STAGE.WORKER_DISPATCH,
    priorityTier: PRIORITY_TIER.CRITICAL,
    run: async () => {},
  });
  assert.equal(accepted, true, 'fresh generation must not be blocked by stale in-flight worker');
  assert.equal(metrics.duplicateGenerationCount, 0);
  releaseOldWorker();
  await Promise.resolve();
});

test('WorldPartitionManager dirty-evaluation fast path skips redundant passes while waking on timers', async () => {
  const hlod = new HlodProxyCoordinator();
  const manager = new WorldPartitionManager({
    cellSizeMeters: 64,
    invertZ: false,
    hlodCoordinator: hlod,
    config: { residency: { safetyRadiusCells: 0, retentionRadiusCells: 0, retentionMs: 100 } },
  });
  manager.upsertSource({
    id: 'player',
    type: STREAMING_SOURCE_TYPE.PLAYER,
    worldPosition: { x: 32, z: 32 },
    safetyRadius: 0,
  }, 0);

  const first = manager.update({ now: 0 });
  assert.equal(first.fastPath, false);
  await Promise.resolve();

  // Frame 2 activates cell 0:0 (and updates p95 latency); frame 3 hits fast path
  manager.update({ now: 16 });
  assert.equal(manager.getCell(0, 0)?.state, CELL_STATE.ACTIVE);
  assert.equal(manager.getStatus().hlod.detailsActive, 1);
  assert.equal(manager.getStatus().hlod.handoffCount, 1);

  const steady = manager.update({ now: 24 });
  assert.equal(steady.fastPath, true);
  assert.ok(manager.getStatus().fastPathSkips >= 1);

  // Move to a new cell -> invalidates fast path
  manager.upsertSource({
    id: 'player',
    type: STREAMING_SOURCE_TYPE.PLAYER,
    worldPosition: { x: 96, z: 32 },
    safetyRadius: 0,
  }, 32);
  const moved = manager.update({ now: 32 });
  assert.equal(moved.fastPath, false);
  assert.equal(manager.getCell(0, 0)?.state, CELL_STATE.RETAINED);

  // Advance past retentionMs (32 + 100 = 132) -> timer wakes full evaluation and evicts 0:0
  const expired = manager.update({ now: 200 });
  assert.equal(expired.fastPath, false);
  assert.equal(manager.getCell(0, 0), null);
  assert.equal(hlod.isProxyVisible('0:0'), true);
  manager.dispose();
});

test('content layers gate cell residency via CellManifest', async () => {
  const manager = new WorldPartitionManager({
    cellSizeMeters: 64,
    invertZ: false,
    config: { residency: { safetyRadiusCells: 0, retentionRadiusCells: 0, retentionMs: 50 } },
  });
  const questManifest = new CellManifest(0, 0, { contentLayers: ['quest-act-2'] });
  manager.registerCellManifest(questManifest);

  manager.upsertSource({
    id: 'player',
    type: STREAMING_SOURCE_TYPE.PLAYER,
    worldPosition: { x: 32, z: 32 },
    safetyRadius: 0,
  }, 0);

  manager.update({ now: 0 });
  await Promise.resolve();
  manager.update({ now: 16 });
  assert.equal(manager.getCell(0, 0), null, 'cell in disabled content layer must not load');

  assert.equal(manager.enableContentLayer('quest-act-2'), true);
  manager.update({ now: 32 });
  await Promise.resolve();
  manager.update({ now: 48 });
  assert.equal(manager.getCell(0, 0)?.state, CELL_STATE.ACTIVE);

  assert.equal(manager.disableContentLayer('quest-act-2'), true);
  manager.update({ now: 64 });
  manager.update({ now: 200 });
  assert.equal(manager.getCell(0, 0), null, 'cell in disabled content layer must evict after retention');
  manager.dispose();
});

test('StreamingMetrics decays waste penalty on demand and caches rolling percentiles', () => {
  const metrics = new StreamingMetrics();
  const cell = new CellRecord(3, 4, 64, { invertZ: false });
  metrics.recordPrefetched(cell);
  metrics.recordCellEvicted(cell, 100);
  assert.equal(metrics.recentWasteByKey.get(cell.key), 1);

  metrics.recordCellDemanded(cell, false);
  assert.equal(metrics.recentWasteByKey.has(cell.key), false, 'waste penalty should decay when cell becomes demanded');

  for (const ms of [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]) {
    metrics.recordRequestToGpu(ms);
  }
  assert.equal(metrics.getP95ReadinessSeconds(), 0.1);
  assert.equal(metrics.getSnapshot().requestToGpuMs.p50, 50);
  metrics.recordRequestToGpu(200);
  assert.equal(metrics.getSnapshot().requestToGpuMs.p99, 200);
});
