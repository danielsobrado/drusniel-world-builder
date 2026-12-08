import test from 'node:test';
import assert from 'node:assert/strict';
import { partitionVegetationCandidates, prefetchPartitionPlacement } from '../src/editor/stylized/PartitionVegetationPreparation.js';
import { PRIORITY_TIER } from '../src/world-partition/CellPriority.js';

function fixture() {
  const candidates = [
    { cx: 0, cz: 0, tier: PRIORITY_TIER.CRITICAL },
    { cx: 1, cz: 0, tier: PRIORITY_TIER.NEAR },
    { cx: 3, cz: -1, tier: PRIORITY_TIER.PREDICTED },
    { cx: 4, cz: -1, tier: PRIORITY_TIER.PREDICTED },
    { cx: 5, cz: -1, tier: PRIORITY_TIER.VISIBLE },
    { cx: 7, cz: 0, tier: PRIORITY_TIER.BACKGROUND },
  ];
  const terrainView = {
    focusChunk: { chunkX: 0, chunkZ: 0 },
    worldPartition: {
      config: { enabled: true, prediction: { maxCorridorSteps: 2 }, scheduler: { workerConcurrency: 3 } },
      lastDesired: { candidates, byKey: new Map(candidates.map(c => [`${c.cx}:${c.cz}`, c])) },
    },
  };
  const requested = [];
  const prepared = {
    window: { x: 0, z: 0, radius: 5 },
    pending: new Map(),
    get: () => null,
    request(x, z, tier) {
      requested.push([x, z, tier]);
      this.pending.set(`${x}:${z}`, {});
    },
  };
  return { terrainView, prepared, requested };
}

test('partition vegetation candidates preserve priority and limit speculative work', () => {
  const { terrainView } = fixture();
  assert.deepEqual(partitionVegetationCandidates(terrainView).map(c => c.cx), [3, 4]);
  terrainView.worldPartition.lastBudgetStatus = { pauseSpeculativeWorkers: true };
  assert.deepEqual(partitionVegetationCandidates(terrainView), []);
  terrainView.worldPartition.config.enabled = false;
  assert.equal(partitionVegetationCandidates(terrainView), null);
});

test('camera cuts fall back until partition has evaluated the new focus', () => {
  const { terrainView } = fixture();
  terrainView.focusChunk.chunkX = 20;
  assert.equal(partitionVegetationCandidates(terrainView), null);
});

test('placement prefetch uses spare capacity, avoids duplicates and respects frame budget', () => {
  const { terrainView, prepared, requested } = fixture();
  assert.equal(prefetchPartitionPlacement(terrainView, prepared, () => true), false);
  assert.equal(prefetchPartitionPlacement(terrainView, prepared, () => false), true);
  assert.equal(prefetchPartitionPlacement(terrainView, prepared, () => false), true);
  assert.equal(prefetchPartitionPlacement(terrainView, prepared, () => false), false);
  assert.deepEqual(requested, [[3, -1, PRIORITY_TIER.PREDICTED], [4, -1, PRIORITY_TIER.PREDICTED]]);
});

test('placement prefetch skips cached samples and never expands the dependency window', () => {
  const { terrainView, prepared, requested } = fixture();
  prepared.window.radius = 3;
  prepared.get = (x) => x === 3 ? {} : null;
  assert.equal(prefetchPartitionPlacement(terrainView, prepared, () => false), false);
  assert.deepEqual(requested, []);
});
