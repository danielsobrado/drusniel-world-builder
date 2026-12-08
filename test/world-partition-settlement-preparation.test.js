import test from 'node:test';
import assert from 'node:assert/strict';
import { settlementApproach, predictedSettlementEntries } from '../src/editor/world/settlements/PartitionSettlementPreparation.js';
import { computeDesiredResidency, DEFAULT_PREDICTION_CONFIG, PREDICTION_POLICY } from '../src/world-partition/CellPriority.js';
import { STREAMING_SOURCE_TYPE } from '../src/world-partition/StreamingSourceTracker.js';

const focus = { x: -10, z: 10 };
const ahead = { x: 130, z: 10 };

function partitionFixture() {
  const source = { id: 'primary', type: STREAMING_SOURCE_TYPE.PLAYER, worldPosition: focus,
    velocity: { x: 40, z: 0 }, acceleration: { x: 0, z: 0 }, forward: { x: 1, z: 0 },
    safetyRadius: 1, priority: 1 };
  const prediction = { ...DEFAULT_PREDICTION_CONFIG, maxCorridorSteps: 3 };
  return {
    config: { enabled: true, prediction },
    cellSizeMeters: 64, invertZ: true,
    sources: new Map([['primary', source]]),
    lastDesired: computeDesiredResidency({ sources: [source], cellSizeMeters: 64, invertZ: true,
      predictionConfig: prediction, p95ReadinessSeconds: 2 }),
  };
}

test('partition approach is canonical, bounded and uses real motion prediction', () => {
  const partition = partitionFixture();
  const approach = settlementApproach(partition, focus, ahead, 140);
  assert.equal(approach.limit, 3);
  assert.ok(approach.points.length > 0 && approach.points.length <= 3);
  assert.ok(approach.points[0].x > focus.x);
  assert.ok(approach.points.every(p => Math.hypot(p.x - focus.x, p.z - focus.z) <= 140 + 1e-9));
});

test('hidden, pressured, disposed and stale partitions never request speculative plans', () => {
  for (const state of [{ hidden: true }, { disposed: true },
    { lastBudgetStatus: { pauseSpeculativeWorkers: true } },
    { lastBudgetStatus: { cancelSpeculativeWork: true } }, { lastDesired: null }]) {
    assert.deepEqual(settlementApproach(Object.assign(partitionFixture(), state), focus, ahead, 140).points, []);
  }
  assert.deepEqual(settlementApproach(partitionFixture(), { x: 10000, z: 10000 }, ahead, 140).points, []);
});

test('disabled partition preserves legacy lookahead; radius-only policy does not speculate', () => {
  assert.deepEqual(settlementApproach(null, focus, ahead, 140).points, [ahead]);
  const partition = partitionFixture();
  partition.config.enabled = false;
  assert.deepEqual(settlementApproach(partition, focus, ahead, 140).points, [ahead]);
  partition.config.enabled = true;
  partition.config.prediction.policy = PREDICTION_POLICY.RADIUS_ONLY;
  partition.lastDesired = computeDesiredResidency({ sources: [...partition.sources.values()], cellSizeMeters: 64,
    predictionConfig: partition.config.prediction });
  assert.deepEqual(settlementApproach(partition, focus, ahead, 140).points, []);
});

test('settlement queries invert Z, deduplicate canonical IDs, skip resident entries and cap plans', () => {
  const entry = (id, cellX) => ({ settlement: { id, cellX, cellZ: -1 } });
  const far = entry('far', 100), near = entry('near', 20), resident = entry('resident', 0);
  const calls = [];
  const field = { entriesNear(...args) {
    calls.push(args);
    return [far, near, resident, near].map(entry => ({ entry }));
  } };
  const approach = { points: [{ x: 20, z: 10 }, { x: 40, z: 20 }], limit: 1 };
  const entries = predictedSettlementEntries(field, focus, approach, 10, 500, e => e === resident);
  assert.deepEqual(calls, [[2, -1, 50], [4, -2, 50]]);
  assert.deepEqual(entries.map(e => e.entry.settlement.id), ['near']);
  assert.equal(entries[0].distance, 210);
  const all = predictedSettlementEntries(field, focus, { ...approach, limit: 10 }, 10, 500, e => e === resident);
  assert.deepEqual(all.map(e => e.entry.settlement.id), ['near', 'far']);
});
