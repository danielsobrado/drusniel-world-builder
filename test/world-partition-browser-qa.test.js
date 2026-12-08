import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeFrameIntervals } from '../src/editor/performance/qa/WorldPartitionBrowserProbe.js';
import { resolveStreamingQaConfig, compareStreamingRuns, streamingMemoryTrends } from '../scripts/lib/world-partition-qa-config.mjs';

const settings = {
  runs: 2, cycles: 2, viewport: { width: 1280, height: 720 },
  bootTimeoutMs: 300000, phaseTimeoutMs: 180000, sampleMs: 1000,
  motion: { durationMs: 20000, turnMs: 4000, reverseAtMs: 12000 },
  minimumMotionMetres: 5, rendererPressureMiB: null,
  worlds: [{ name: 'procedural', poses: ['forest', 'grassland'] }],
};
const fixtures = { poses: ['forest', 'grassland'].map((id, i) => ({
  id, world: 'procedural', mode: 'player', x: i * 1000, z: 0, yaw: 0, pitch: -.08,
})) };

test('QA configuration resolves canonical fixture poses and validates thresholds and timing', () => {
  const config = resolveStreamingQaConfig(settings, fixtures, { rendererPressureMiB: 256 });
  assert.equal(config.worlds[0].poses[1].x, 1000);
  assert.equal(config.rendererPressureMiB, 256);
  assert.throws(() => resolveStreamingQaConfig(settings, fixtures, { runs: 0 }), /runs/);
  assert.throws(() => resolveStreamingQaConfig(settings, fixtures, { rendererPressureMiB: 1 }), /threshold/);
  assert.throws(() => resolveStreamingQaConfig(settings, fixtures, { motion: { durationMs: 10, turnMs: 20, reverseAtMs: 5 } }), /timeline/);
  assert.throws(() => resolveStreamingQaConfig(settings, fixtures, { worlds: [{ name: 'procedural', poses: ['forest', 'missing'] }] }), /pose/);
});

test('frame summaries preserve missing samples and count severe hitches independently', () => {
  assert.deepEqual(summarizeFrameIntervals([]), { frames: 0, p50Ms: null, p95Ms: null,
    p99Ms: null, maxMs: null, over33Ms: 0, over50Ms: 0, over100Ms: 0 });
  const values = [10, 20, 40, 60, 120, NaN, -1];
  assert.deepEqual(summarizeFrameIntervals(values), { frames: 5, p50Ms: 40, p95Ms: 120,
    p99Ms: 120, maxMs: 120, over33Ms: 3, over50Ms: 2, over100Ms: 1 });
});

function phase(id, bytes, p95) {
  return { id, result: { elapsedMs: 100, frame: { p95Ms: p95, p99Ms: p95 },
    gpuFrameMs: null, outcome: { distance: 10 }, after: { state: { rendererBytes: bytes,
      jsHeapBytes: null, partition: { trackedCells: 5, resourceCache: { logicalOwners: 3 } } },
      resources: { total: bytes + 100 } } } };
}

test('A/B comparisons match run and phase identities and never fabricate unavailable GPU timings', () => {
  const off = { run: 1, partition: false, checkFailures: [], phases: [phase('motion', 100, 20)] };
  const on = { run: 1, partition: true, checkFailures: [], phases: [phase('motion', 80, 15)] };
  const result = compareStreamingRuns([on, off]);
  assert.equal(result.length, 1);
  assert.equal(result[0].p95DeltaMs, -5);
  assert.equal(result[0].rendererBytesDelta, -20);
  assert.equal(result[0].gpuP95DeltaMs, null);
  assert.deepEqual(compareStreamingRuns([off, { ...on, checkFailures: ['failed'] }]), []);
  assert.deepEqual(compareStreamingRuns([off, { ...on, run: 2 }]), []);
  assert.deepEqual(compareStreamingRuns([off, { ...on, phases: [phase('different', 80, 15)] }]), []);
});

test('memory trends compare only repeated settled anchor samples of the same world', () => {
  const run = { phases: [phase('procedural/1/return-anchor/settle', 100, 20),
    phase('procedural/1/forest/motion', 900, 20),
    phase('procedural/2/return-anchor/settle', 120, 20),
    phase('astalor/1/return-anchor/settle', 300, 20)] };
  const [procedural, imported] = streamingMemoryTrends(run);
  assert.equal(procedural.samples.length, 2);
  assert.equal(procedural.growth.rendererBytes, 20);
  assert.equal(procedural.growth.trackedBytes, 20);
  assert.equal(procedural.growth.jsHeapBytes, null);
  assert.equal(procedural.growth.logicalOwners, 0);
  assert.equal(imported.growth.rendererBytes, null);
});
