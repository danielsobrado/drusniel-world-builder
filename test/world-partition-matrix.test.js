import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CELL_STATE,
  HlodProxyCoordinator,
  PREDICTION_POLICY,
  STREAMING_SOURCE_TYPE,
  SettlementCellProvider,
  WorldPartitionManager,
} from '../src/world-partition/index.js';

/**
 * Deterministic mock provider that simulates async worker latency and per-cell CPU/GPU bytes.
 */
function createMockProvider(id, { cpuBytes = 512 * 1024, gpuBytes = 256 * 1024, failKeys = new Set() } = {}) {
  return {
    id,
    activeCount: 0,
    async loadCell(cell) {
      await Promise.resolve();
      if (failKeys.has(cell.key)) {
        throw new Error(`Simulated failure for ${cell.key}`);
      }
      return { payload: { key: cell.key }, cpuBytes, gpuBytes };
    },
    uploadToGpu() {
      return { gpuBytes };
    },
    activateCell() {
      this.activeCount += 1;
    },
    evictCell() {
      this.activeCount = Math.max(0, this.activeCount - 1);
    },
  };
}

// The manager stamps async completions with its own clock; it must be the frames' clock, or
// ages mix simulated and process time and the result depends on how old the process is.
let simulatedNow = 0;

async function stepFrames(manager, {
  frames,
  startMs = 0,
  dtMs = 16.667,
  onFrame = null,
  maxGpuCommits = 4,
  isIdle = false,
}) {
  let now = startMs;
  for (let i = 0; i < frames; i += 1) {
    simulatedNow = now;
    onFrame?.(i, now);
    manager.update({ now, maxGpuCommits, isIdle });
    await Promise.resolve();
    await Promise.resolve();
    now += dtMs;
  }
  return now;
}

test('12-scenario World Partition acceptance matrix meets invariants', async () => {
  const scenarios = [
    'cold-start',
    'constant-walking',
    'running',
    'abrupt-180-reversal',
    'third-person-orbit',
    'fast-flight',
    'teleport',
    'dense-forest',
    'dense-settlement',
    'repeated-boundary-crossing',
    'memory-pressure',
    'background-restore',
  ];

  for (const scenario of scenarios) {
    const hlod = new HlodProxyCoordinator();
    const isMemoryPressure = scenario === 'memory-pressure';
    simulatedNow = 0;
    const manager = new WorldPartitionManager({
      cellSizeMeters: 64,
      invertZ: false,
      now: () => simulatedNow,
      hlodCoordinator: hlod,
      config: {
        residency: {
          safetyRadiusCells: 1,
          retentionRadiusCells: 2,
          retentionMs: isMemoryPressure ? 100 : 1200,
          maxActiveCells: isMemoryPressure ? 12 : 49,
          maxCpuReadyCells: isMemoryPressure ? 16 : 81,
        },
        scheduler: {
          mainThreadBudgetMs: 2.0,
          idleMainThreadBudgetMs: 5.0,
          maxGpuCommitsPerFrame: 2,
          maxGpuCommitsIdle: 4,
          workerConcurrency: 4,
        },
        memory: isMemoryPressure
          ? { softCpuMiB: 2, hardCpuMiB: 4, softGpuMiB: 2, hardGpuMiB: 4 }
          : { softCpuMiB: 384, hardCpuMiB: 512 },
      },
    });

    manager.registerProvider(createMockProvider('terrain', {
      cpuBytes: isMemoryPressure ? 512 * 1024 : 64 * 1024,
      gpuBytes: 64 * 1024,
    }));

    if (scenario === 'dense-forest') {
      manager.registerProvider(createMockProvider('vegetation', { cpuBytes: 256 * 1024, gpuBytes: 256 * 1024 }));
    }
    if (scenario === 'dense-settlement') {
      manager.entityIndex.registerSettlement('burg-18', { id: 'burg-18', wealth: 999 }, ['0:0', '1:0', '0:1', '1:1']);
      manager.registerProvider(new SettlementCellProvider());
    }

    if (scenario === 'cold-start') {
      manager.upsertSource({ id: 'player', type: STREAMING_SOURCE_TYPE.PLAYER, worldPosition: { x: 32, z: 32 }, safetyRadius: 1 }, 0);
      await stepFrames(manager, { frames: 20, isIdle: true });
      assert.equal(manager.getCell(0, 0)?.state, CELL_STATE.ACTIVE);
    } else if (scenario === 'constant-walking') {
      await stepFrames(manager, {
        frames: 30,
        onFrame: (i, now) => {
          manager.upsertSource({
            id: 'player',
            type: STREAMING_SOURCE_TYPE.PLAYER,
            worldPosition: { x: 32 + i * 0.8, z: 32 },
            velocity: { x: 4.5, z: 0 },
            safetyRadius: 1,
          }, now);
        },
      });
    } else if (scenario === 'running') {
      await stepFrames(manager, {
        frames: 30,
        onFrame: (i, now) => {
          manager.upsertSource({
            id: 'player',
            type: STREAMING_SOURCE_TYPE.PLAYER,
            worldPosition: { x: 32 + i * 2.5, z: 32 },
            velocity: { x: 9.0, z: 0 },
            safetyRadius: 1,
          }, now);
        },
      });
    } else if (scenario === 'abrupt-180-reversal') {
      await stepFrames(manager, {
        frames: 30,
        onFrame: (i, now) => {
          const x = i < 15 ? 32 + i * 3 : 32 + (30 - i) * 3;
          const vx = i < 15 ? 9 : -9;
          manager.upsertSource({
            id: 'player',
            type: STREAMING_SOURCE_TYPE.PLAYER,
            worldPosition: { x, z: 32 },
            velocity: { x: vx, z: 0 },
            safetyRadius: 1,
          }, now);
        },
      });
    } else if (scenario === 'third-person-orbit') {
      await stepFrames(manager, {
        frames: 24,
        onFrame: (i, now) => {
          const angle = (i / 24) * Math.PI * 2;
          manager.upsertSource({
            id: 'player',
            type: STREAMING_SOURCE_TYPE.PLAYER,
            worldPosition: { x: 32, z: 32 },
            velocity: { x: 0, z: 0 },
            safetyRadius: 1,
          }, now);
          manager.upsertSource({
            id: 'camera',
            type: STREAMING_SOURCE_TYPE.CAMERA,
            worldPosition: { x: 32 + Math.cos(angle) * 8, z: 32 + Math.sin(angle) * 8 },
            forward: { x: -Math.cos(angle), z: -Math.sin(angle) },
            visibilityRadius: 2,
          }, now);
        },
      });
      assert.equal(manager.getCell(0, 0)?.state, CELL_STATE.ACTIVE);
    } else if (scenario === 'fast-flight') {
      await stepFrames(manager, {
        frames: 25,
        onFrame: (i, now) => {
          manager.upsertSource({
            id: 'fly',
            type: STREAMING_SOURCE_TYPE.VEHICLE,
            worldPosition: { x: 32 + i * 10, z: 32 },
            velocity: { x: 40, z: 0 },
            safetyRadius: 1,
          }, now);
        },
      });
    } else if (scenario === 'teleport') {
      manager.upsertSource({ id: 'player', type: STREAMING_SOURCE_TYPE.PLAYER, worldPosition: { x: 32, z: 32 }, safetyRadius: 1 }, 0);
      await stepFrames(manager, { frames: 12 });
      const tp = manager.createTeleportSource({ x: 2000, z: 2000 }, { safetyRadius: 1, now: 200 });
      let readyResolved = false;
      const readyPromise = tp.waitForReady().then(() => { readyResolved = true; });
      await stepFrames(manager, { frames: 25, startMs: 220, isIdle: true });
      await readyPromise;
      assert.equal(readyResolved, true, 'teleport destination must become ready before relocation');
      assert.equal(manager.areCellsReady(tp.requiredKeys), true);
      tp.release();
    } else if (scenario === 'dense-forest' || scenario === 'dense-settlement') {
      manager.upsertSource({ id: 'player', type: STREAMING_SOURCE_TYPE.PLAYER, worldPosition: { x: 48, z: 48 }, safetyRadius: 1 }, 0);
      await stepFrames(manager, { frames: 20, isIdle: true });
      if (scenario === 'dense-settlement') {
        assert.equal(manager.entityIndex.getSettlement('burg-18').wealth, 999);
      }
    } else if (scenario === 'repeated-boundary-crossing') {
      // Oscillate across x = 64 boundary; retention hysteresis prevents eviction churn
      await stepFrames(manager, {
        frames: 30,
        onFrame: (i, now) => {
          const x = i % 2 === 0 ? 62 : 66;
          manager.upsertSource({
            id: 'player',
            type: STREAMING_SOURCE_TYPE.PLAYER,
            worldPosition: { x, z: 32 },
            safetyRadius: 1,
          }, now);
        },
      });
      assert.equal(manager.metrics.evictionReloadChurn, 0, 'hysteresis should prevent boundary ping-pong churn');
    } else if (scenario === 'memory-pressure') {
      await stepFrames(manager, {
        frames: 40,
        dtMs: 120,
        onFrame: (i, now) => {
          manager.upsertSource({
            id: 'player',
            type: STREAMING_SOURCE_TYPE.PLAYER,
            worldPosition: { x: 32 + i * 64, z: 32 },
            velocity: { x: 20, z: 0 },
            safetyRadius: 1,
          }, now);
        },
      });
      const status = manager.getStatus();
      assert.ok(status.budget.retainedCells <= 16, 'memory pressure should evict retained cells');
    } else if (scenario === 'background-restore') {
      manager.upsertSource({ id: 'player', type: STREAMING_SOURCE_TYPE.PLAYER, worldPosition: { x: 32, z: 32 }, safetyRadius: 1 }, 0);
      await stepFrames(manager, { frames: 10 });
      manager.setDocumentHidden(true, 200);
      const hiddenResult = manager.update({ now: 250 });
      assert.equal(hiddenResult.paused, true);
      manager.setDocumentHidden(false, 10000);
      assert.equal(manager.sources.get('player').velocity.x, 0);
      const resumed = manager.update({ now: 10016 });
      assert.equal(resumed.paused, false);
    }

    // Universal acceptance invariants across every scenario
    const snap = manager.metrics.getSnapshot();
    assert.equal(hlod.verifyNoHoles(), true, `${scenario}: must have 0 HLOD holes`);
    assert.equal(snap.visibleHoleCount, 0, `${scenario}: visibleHoleCount must be 0`);
    assert.equal(snap.duplicateGenerationCount, 0, `${scenario}: duplicateGenerationCount must be 0`);
    manager.dispose();
  }
});

test('A/B/C/D/E prediction policies all execute deterministically and report precision/recall', async () => {
  const policies = [
    PREDICTION_POLICY.RADIUS_ONLY,
    PREDICTION_POLICY.FIXED_VELOCITY,
    PREDICTION_POLICY.LATENCY_ADAPTIVE,
    PREDICTION_POLICY.LATENCY_FRUSTUM,
    PREDICTION_POLICY.LATENCY_FRUSTUM_PATH,
  ];

  for (const policy of policies) {
    const manager = new WorldPartitionManager({
      cellSizeMeters: 64,
      invertZ: false,
      config: {
        residency: { safetyRadiusCells: 1, retentionRadiusCells: 2 },
        prediction: { enabled: true, policy, fixedLeadSeconds: 1.5 },
      },
    });
    manager.registerProvider(createMockProvider('terrain'));
    if (policy === PREDICTION_POLICY.LATENCY_FRUSTUM_PATH) {
      manager.upsertSource({
        id: 'route',
        type: STREAMING_SOURCE_TYPE.PATH,
        worldPosition: { x: 32, z: 32 },
        waypoints: [{ x: 160, z: 32 }, { x: 224, z: 32 }],
      }, 0);
    }

    await stepFrames(manager, {
      frames: 24,
      onFrame: (i, now) => {
        manager.upsertSource({
          id: 'player',
          type: STREAMING_SOURCE_TYPE.PLAYER,
          worldPosition: { x: 32 + i * 4, z: 32 },
          velocity: { x: 12, z: 0 },
          forward: { x: 1, z: 0 },
          safetyRadius: 1,
        }, now);
      },
    });

    const snap = manager.metrics.getSnapshot();
    assert.ok(snap.prefetchPrecision >= 0 && snap.prefetchPrecision <= 1);
    assert.ok(snap.prefetchRecall >= 0 && snap.prefetchRecall <= 1);
    manager.dispose();
  }
});
