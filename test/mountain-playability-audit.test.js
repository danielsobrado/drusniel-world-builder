import assert from 'node:assert/strict';
import test from 'node:test';
import { coveredSegmentIntervals, scanCoveredPolyline } from '../src/editor/world/mountains/MorphologyAuditSampling.js';
import { auditMorphologyPlayability } from '../src/editor/world/mountains/MorphologyPlayabilityAudit.js';

const rectangles = [{ minX: 0, maxX: 5, minZ: -1, maxZ: 1 }, { minX: 4, maxX: 8, minZ: -1, maxZ: 1 },
  { minX: 10, maxX: 12, minZ: -1, maxZ: 1 }];
test('clips crossing polylines, merges overlap and never measures across unprepared gaps', () => {
  const a = { x: -2, z: 0 };
  const b = { x: 18, z: 0 };
  assert.deepEqual(coveredSegmentIntervals(a, b, rectangles), [[0.1, 0.5], [0.6, 0.7]]);
  const budget = { remaining: 100, exhausted: false };
  const links = [];
  const result = scanCoveredPolyline([a, b], rectangles, { stepCells: 1, metersPerCell: 2, budget,
    sample: (x) => x, visit: (current, previous) => { if (previous) links.push([previous.x, current.x]); } });
  assert.ok(Math.abs(result.sampledMeters - 20) < 1e-6);
  assert.ok(links.every(([x, y]) => y - x <= 1 + 1e-6));
});
const settings = { sampleStepMeters: 1, maxRoadGrade: 0.14, maxWadeDepthMeters: 0.4,
  maxRiverRiseMeters: 0.2, maxSettlementShiftMeters: 250, maxSamples: 100 };
function generator({ steep = false, missing = false, dryRiver = false } = {}) {
  return {
    source: { physical: { widthMeters: 20 }, bounds: { minCellX: 0, minCellZ: 0, widthCells: 20, heightCells: 20 },
      atlas: { width: 20, height: 20 }, settlements: [{ id: 1, cellX: 2, cellZ: 2 }],
      routes: [{ id: 3, points: [[0, 0], [10, 0]] }], rivers: [{ id: 4, points: [[0, 5], [10, 5]] }] },
    regionalMorphology: { regions: [{ originX: 0, originZ: 0, maxX: 10, maxZ: 10 }] },
    ensureSettlementField: () => ({ findById: () => missing ? null : { settlement: { cellX: 2, cellZ: 2 } } }),
    ensureTrailGrading: () => ({ routes: [{ index: 0, points: [{ x: 0, z: 0 }, { x: 10, z: 0 }] }] }),
    sampleWater: (x, z) => ({ kind: z === 5 && !dryRiver ? 3 : 0, bodyId: z === 5 && !dryRiver ? 1028 : 0,
      depth: z === 5 ? 1 : 0, bedHeight: steep && z === 0 ? x : 0, surfaceHeight: steep ? x : 20 - x }),
  };
}
test('audits final water and ground samples and refuses a false clean result when budget runs out', () => {
  const good = auditMorphologyPlayability(generator(), settings);
  assert.equal(good.verdict, 'PASS_SAMPLED_SCOPE');
  assert.equal(good.roads.sampledMeters, 10);
  assert.equal(good.rivers.uphillIntervals, 0);
  const bad = auditMorphologyPlayability(generator({ steep: true, missing: true }), settings);
  assert.equal(bad.verdict, 'FAIL');
  assert.equal(bad.settlements.missing, 1);
  assert.ok(bad.roads.steepIntervals > 0 && bad.rivers.uphillIntervals > 0);
  const partial = auditMorphologyPlayability(generator(), { ...settings, maxSamples: 1 });
  assert.equal(partial.verdict, 'INCOMPLETE');
});


test('dry river channels cannot receive a passing sampled verdict', () => {
  const result = auditMorphologyPlayability(generator({ dryRiver: true }), settings);
  assert.equal(result.verdict, 'FAIL');
  assert.ok(result.rivers.drySamples > 0);
  assert.ok(result.issues.some((issue) => issue.kind === 'river-dry'));
});
