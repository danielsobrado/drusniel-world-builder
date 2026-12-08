import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldPartitionFlight, flightPose, continuityTransition } from '../src/editor/performance/qa/WorldPartitionFlight.js';
import { compareHardwareBaseline } from '../scripts/lib/world-partition-baseline.mjs';

test('flight follows a deterministic continuous out-and-back route with signed coordinates', () => {
  const start = { x: -100, z: 100, yaw: 0 };
  const settings = { stepsPerLeg: 120, distanceCells: 12, pitch: -.25 };
  const points = Array.from({ length: 241 }, (_, i) => flightPose(start, i, settings, 64));
  assert.equal(points[0].z, 100);
  assert.equal(points[120].z, -668);
  assert.equal(points[240].z, 100);
  assert.equal(points[121].yaw, Math.PI);
  for (let i = 1; i < points.length; i++) {
    assert.ok(Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z) <= 6.400001);
  }
});

test('continuity checks only compare known evidence in the same canonical cell', () => {
  const before = { key: '-1:2', terrain: true, trees: true, settlements: { a: true, b: true } };
  const after = { key: '-1:2', terrain: false, trees: false, settlements: { a: false } };
  assert.deepEqual(continuityTransition(before, after), [
    'terrain-publication-loss', 'tree-publication-loss', 'settlement-publication-loss:a',
  ]);
  assert.deepEqual(continuityTransition(before, { ...after, key: '0:2' }), []);
  assert.deepEqual(continuityTransition(before, { ...after, terrain: null, trees: null, settlements: null }), []);
  assert.deepEqual(continuityTransition(null, after), []);
});

const policy = { minimumRuns: 2, metrics: {
  p95Ms: { kinds: ['flight'], relative: .1, absolute: 2 },
  gpuP95Ms: { kinds: ['flight'], relative: .1, absolute: 2 },
} };

function report(cpu = 20, gpu = 10) {
  return { schemaVersion: 2, complete: true, visualOnly: false, config: { runs: 2, cycles: 1 },
    runs: [false, true].flatMap(partition => [1, 2].map(run => ({
      partition, run, checkFailures: [], environment: { partition, backend: 'webgpu', headless: false,
        adapter: { fallback: false, device: 'same-device' }, browserVersion: 'same-browser' },
      phases: [{ id: 'procedural/1/flight', kind: 'flight',
        result: { frame: { p95Ms: cpu + run - 1 }, gpuFrameMs: gpu } }],
    }))) };
}

test('baseline uses independent median samples and absolute-or-relative tolerance', () => {
  const result = compareHardwareBaseline(report(), report(21), policy);
  assert.equal(result.passed, true);
  assert.equal(result.checks.length, 4);
  assert.equal(result.checks[0].reference, 20.5);
  assert.equal(result.checks[0].limit, 22.55);
  const failed = compareHardwareBaseline(report(), report(24), policy);
  assert.equal(failed.failed, 2);
  assert.equal(failed.passed, false);
});

test('missing GPU samples cannot pass a strict threshold', () => {
  const result = compareHardwareBaseline(report(), report(20, null), policy);
  assert.equal(result.unverified, 2);
  assert.equal(result.passed, false);
});

test('baseline rejects video, incomplete runs, missing variants and hardware changes', () => {
  const baseline = report();
  assert.throws(() => compareHardwareBaseline(baseline, { ...report(), visualOnly: true }, policy), /non-video/);
  assert.throws(() => compareHardwareBaseline(baseline, { ...report(), complete: false }, policy), /Complete/);
  const candidate = report();
  candidate.runs.pop();
  assert.throws(() => compareHardwareBaseline(baseline, candidate, policy), /Insufficient/);
  const single = report();
  single.runs = single.runs.filter(run => run.partition);
  assert.throws(() => compareHardwareBaseline(baseline, single, policy), /Both/);
  const changed = report();
  for (const run of changed.runs) run.environment.adapter.device = 'other-device';
  assert.throws(() => compareHardwareBaseline(baseline, changed, policy), /differ/);
});

test('flight advances only after rendering, detects missing terrain and returns to canonical start after rebasing', async () => {
  let offset = { x: 0, z: 0 };
  const start = { x: 0, z: 0, yaw: 0 };
  const settings = { stepsPerLeg: 2, distanceCells: 1, pitch: -.25, heightAboveGround: 35,
    settlementSampleFrames: 99, maxEvents: 1 };
  const camera = { position: { set(x, y, z) { Object.assign(this, { x, y, z }); } },
    rotation: { set() {} }, updateMatrixWorld() {} };
  const terrainView = { worldStore: { chunkSize: 32, tileSize: 2 }, slots: [],
    floatingOrigin: { toRender: (x, z) => ({ x: x - offset.x, z: z - offset.z }),
      toCanonical: (x, z) => ({ x: x + offset.x, z: z + offset.z }) },
    getWorldHeight: () => 0 };
  const viewModeController = { mode: 'fly', camera, freeFly: { camera, keys: new Set(), euler: { copy() {} } } };
  const probe = new WorldPartitionFlight({ terrainView, viewModeController, stylizedSurface: {} }, start, settings);
  probe.beforeMovement();
  probe.beforeMovement();
  assert.equal(probe.step, 0);
  terrainView.slots = [{ activeDescriptor: { key: '0:0' }, mesh: { visible: true }, page: {} }];
  probe.afterFrame(0);
  for (let i = 1; i <= 4; i++) {
    if (i === 2) offset = { x: 1000, z: -1000 };
    probe.beforeMovement();
    terrainView.slots = [];
    probe.afterFrame(i * 16);
  }
  const result = await probe.finished;
  assert.equal(result.renderedSteps, 5);
  assert.equal(result.distance, 128);
  assert.deepEqual(result.chunks, ['0:0', '0:1']);
  assert.equal(result.missingTerrainFrames, 4);
  assert.equal(result.maxMissingTerrainRun, 4);
  assert.equal(result.eventCounts['terrain-publication-loss'], 1);
  assert.equal(result.events.length, 1);
  assert.deepEqual(terrainView.floatingOrigin.toCanonical(camera.position.x, camera.position.z), { x: 0, z: 0 });
});
