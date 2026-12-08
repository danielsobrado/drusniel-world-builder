import test from 'node:test';
import assert from 'node:assert/strict';
import { rendererMemoryPressure } from '../src/world-partition/RendererMemoryPressure.js';
import { WorldPartitionManager } from '../src/world-partition/WorldPartitionManager.js';
import { STREAMING_SOURCE_TYPE } from '../src/world-partition/StreamingSourceTracker.js';
import { PREDICTION_POLICY, PRIORITY_TIER } from '../src/world-partition/CellPriority.js';
import { ObjectCellProvider } from '../src/world-partition/providers/ObjectCellProvider.js';
import { RegionalResourceBudget } from '../src/editor/performance/RegionalResourceBudget.js';

const MIB = 1024 * 1024;
const settings = { maxRendererMiB: 100, recoveryRatio: 0.8 };

test('renderer pressure uses hysteresis and treats missing accounting as unknown', () => {
  const renderer = { info: { memory: { total: 101 * MIB } } };
  assert.equal(rendererMemoryPressure(renderer, settings).active, true);
  renderer.info.memory.total = 90 * MIB;
  assert.equal(rendererMemoryPressure(renderer, settings, true).active, true);
  assert.equal(rendererMemoryPressure(renderer, settings, false).active, false);
  renderer.info.memory.total = 80 * MIB;
  assert.equal(rendererMemoryPressure(renderer, settings, true).active, false);
  assert.equal(rendererMemoryPressure({}, settings), null);
  assert.equal(rendererMemoryPressure(renderer, null), null);
});

function stressFixture() {
  let now = 0;
  const renderer = { info: { memory: { total: 101 * MIB } } };
  const manager = new WorldPartitionManager({ cellSizeMeters: 64, invertZ: false, now: () => now,
    config: { residency: { safetyRadiusCells: 0, retentionRadiusCells: 0, retentionMs: 0 },
      prediction: { policy: PREDICTION_POLICY.FIXED_VELOCITY, fixedLeadSeconds: 1.5 },
      scheduler: { workerConcurrency: 4, maxGpuCommitsPerFrame: 8 } } });
  manager.registerProvider({ id: 'terrain',
    getRendererMemoryPressure: active => rendererMemoryPressure(renderer, settings, active),
    loadCell: async () => ({ payload: {}, cpuBytes: 1024 }),
    getRenderReadiness: () => ({ ready: true }),
  });
  manager.registerProvider(new ObjectCellProvider({ objectMap: {
    queryBounds: () => [{ definitionKey: 'house' }],
  } }));
  const move = x => manager.upsertSource({ id: 'primary', type: STREAMING_SOURCE_TYPE.PLAYER,
    worldPosition: { x, z: 32 }, velocity: { x: 120, z: 0 }, safetyRadius: 0 }, now);
  const frame = async () => {
    now += 16;
    manager.update({ now, budgetMs: 100, maxGpuCommits: 8 });
    for (let i = 0; i < 16; i++) await Promise.resolve();
  };
  const frames = async count => { for (let i = 0; i < count; i++) await frame(); };
  return { manager, renderer, move, frames, time: () => now };
}

test('120 distant moves under renderer pressure preserve critical admission and bound records and leases', async () => {
  const { manager, move, frames, renderer } = stressFixture();
  for (let i = 0; i < 120; i++) {
    move(i * 640 + 32);
    await frames(8);
    assert.equal(manager.lastBudgetStatus.rendererPressure.active, true);
    assert.equal(manager.lastBudgetStatus.pauseSpeculativeWorkers, true);
    assert.equal(manager.lastBudgetStatus.overHardMemory, false);
    assert.ok(manager.areCellsReady([`${i * 10}:0`]));
    assert.ok(manager.cells.size <= 2);
    assert.ok(manager.resourceCache.getStats().logicalOwners <= 2);
    assert.ok([...manager.cells.values()].every(cell => cell.priorityTier <= PRIORITY_TIER.NEAR));
  }
  renderer.info.memory.total = 79 * MIB;
  await frames(8);
  assert.equal(manager.lastBudgetStatus.rendererPressure.active, false);
  manager.dispose();
  assert.equal(manager.cells.size, 0);
  assert.equal(manager.resourceCache.getStats().logicalOwners, 0);
});

test('repeated teleport waits settle together and cancelled or expired sources cannot leak waiters', async () => {
  const { manager, move, frames, time } = stressFixture();
  move(32);
  await frames(8);
  for (let i = 1; i <= 40; i++) {
    const position = { x: i * 640 + 32, z: 32 };
    const teleport = manager.createTeleportSource(position, { safetyRadius: 0, now: time() });
    const first = teleport.waitForReady(), second = teleport.waitForReady();
    assert.equal(first, second);
    await frames(8);
    assert.equal(manager.teleportWaiters.size, 0);
    assert.equal((await first).cancelled, false);
    assert.equal((await second).cancelled, false);
    move(position.x);
    teleport.release();
    assert.equal((await teleport.waitForReady()).cancelled, true);
    await frames(8);
    assert.equal(manager.teleportWaiters.size, 0);
    assert.equal(manager.sources.size, 1);
    assert.ok(manager.cells.size <= 2);
  }
  const expired = manager.createTeleportSource({ x: -640, z: 32 }, { safetyRadius: 0, ttlMs: 1, now: time() });
  const waiting = expired.waitForReady();
  await frames(2);
  assert.equal(manager.teleportWaiters.size, 0);
  assert.equal((await waiting).expired, true);
  assert.equal(manager.teleportWaiters.size, 0);
  manager.dispose();
});

test('regional retirement respects active slots, per-frame limits and hysteretic recovery target', () => {
  const registered = new Set(), retired = [];
  const info = { memory: { total: 90 * MIB }, memoryMap: new Map() };
  const texture = id => {
    const t = { dispose() { retired.push(id); registered.delete(t); info.memory.total -= 10 * MIB; } };
    registered.add(t);
    info.memoryMap.set(t, 10 * MIB);
    return t;
  };
  const active = texture('active'), idleA = texture('idleA'), idleB = texture('idleB');
  const surface = { terrainView: {
    renderer: { _textures: registered, info },
    worldPartition: { config: { enabled: true }, lastBudgetStatus: {
      rendererPressure: { active: true, bytes: 90 * MIB, recoveryBytes: 80 * MIB },
    } },
    slots: [active, idleA, idleB].map((tileTexture, i) => ({ tileTexture, mesh: { visible: i === 0 } })),
  }, waterSlots: [] };
  const budget = new RegionalResourceBudget({ ...settings, sampleIntervalMs: 10, idleMs: 10,
    maxTrackedTextureMiB: 1000, evictionsPerFrame: 1 });
  budget.update(surface, 0);
  assert.deepEqual(retired, []);
  budget.update(surface, 10, () => true);
  assert.deepEqual(retired, []);
  budget.update(surface, 10);
  assert.deepEqual(retired, ['idleA']);
  budget.update(surface, 20);
  assert.deepEqual(retired, ['idleA']);
  assert.equal(registered.has(active), true);
});
