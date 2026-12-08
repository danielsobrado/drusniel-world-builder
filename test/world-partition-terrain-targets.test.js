import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyPartitionTerrainTargets,
  createTerrainSlotPlan,
  selectTerrainResidentDescriptors,
} from '../src/editor/world/TerrainStreamingPlan.js';

const options = {
  focusWorld: { x: 0, z: 0 },
  tileSize: 2,
  chunkSize: 32,
  loadRadius: 1,
  unloadRadius: 2,
  prefetchSeconds: 0,
  slotCount: 12,
};

test('partition candidates drive real slot assignments without displacing the safety ring', () => {
  const selection = selectTerrainResidentDescriptors(options);
  const candidates = [{ cx: 4, cz: -3 }, { cx: 4, cz: -3 }, { cx: 5, cz: -3 }];
  const targets = applyPartitionTerrainTargets({ ...options, selection, candidates });
  const keys = new Set(targets.map(({ key }) => key));
  assert.equal(targets.length, options.slotCount);
  assert.equal(keys.size, targets.length);
  for (let z = -1; z <= 1; z++) {
    for (let x = -1; x <= 1; x++) {
      assert.ok(targets.some((d) => d.chunkX === x && d.chunkZ === z));
    }
  }
  assert.deepEqual(targets.slice(9, 11).map(({ chunkX, chunkZ }) => [chunkX, chunkZ]), [[4, -3], [5, -3]]);
  const slots = Array.from({ length: options.slotCount }, (_, slotIndex) => ({ slotIndex, lastUsed: 0 }));
  const plan = createTerrainSlotPlan({ slots, targets, focusChunk: selection.currentChunk });
  assert.ok(plan.assignments.some(({ descriptor }) => descriptor.chunkX === 4 && descriptor.chunkZ === -3));
  assert.equal(plan.assignments.length, options.slotCount);
});

test('terrain falls back to the existing selection without a partition plan', () => {
  const selection = selectTerrainResidentDescriptors(options);
  for (const candidates of [null, []]) {
    assert.equal(applyPartitionTerrainTargets({ ...options, selection, candidates }), selection.descriptors);
  }
});

test('partition cannot exceed slot capacity when the safety ring fills the pool', () => {
  const constrained = { ...options, slotCount: 9 };
  const selection = selectTerrainResidentDescriptors(constrained);
  const targets = applyPartitionTerrainTargets({
    ...constrained, selection, candidates: [{ cx: 100, cz: 100 }],
  });
  assert.deepEqual(targets, selection.descriptors);
});
