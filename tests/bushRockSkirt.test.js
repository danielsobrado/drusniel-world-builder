import assert from 'node:assert/strict';
import test from 'node:test';
import { StylizedBushView } from '../src/editor/stylized/StylizedBushView.js';
import { rockSkirtProximity } from '../src/editor/stylized/MicrohabitatField.js';
import { CANDIDATE_PENDING } from '../src/editor/stylized/StableScatterManifest.js';

test('a boulder skirt peaks at its footprint and fades a few metres out', () => {
  const rocks = [{ x: 0, z: 0, radius: 1 }];
  assert.equal(rockSkirtProximity(1, 0, rocks), 1);
  assert.ok(rockSkirtProximity(2.5, 0, rocks) > 0.2);
  assert.equal(rockSkirtProximity(3.7, 0, rocks), 0);
  assert.equal(rockSkirtProximity(1, 0, []), 0);
});

function evaluator(rockSkirt, rockSource) {
  const view = Object.assign(Object.create(StylizedBushView.prototype), {
    config: { bushes: { radius: 0.55, rockSkirt }, trees: {} },
    clusterField: { sample: () => ({ density: 0.05, edge: 0, coverage: 0, slope: 0, clusterId: 1 }) },
    terrainView: { getCanonicalHeight: () => 0 },
  });
  return view.createCandidateEvaluator(null, () => null, rockSource);
}

test('shrubs gather around boulders, from the candidate chunk\'s own rocks', () => {
  const rocks = { 0: [{ x: 0, z: 0, radius: 1 }] };
  const source = { blockerSnapshotForChunk: (x, z, halo) => (halo === 0 && x === 0 ? { placements: rocks[z] ?? [] } : null) };
  const candidate = (x, priority, ownerChunkZ = 0) => ({ x, z: 0, priority, scale: 1, height: 0, tileId: 6, ownerChunkX: 0, ownerChunkZ });
  const accepted = (evaluate, x) => [...Array(20).keys()].filter(i => evaluate(candidate(x, i / 20))).length;
  const withSkirt = evaluator(0.7, source);
  const without = evaluator(0, source);
  assert.ok(accepted(withSkirt, 1.4) > accepted(without, 1.4) * 3);
  assert.equal(accepted(withSkirt, 6), accepted(without, 6));
  // Not prepared yet: the candidate waits rather than settling without its rocks.
  const pending = evaluator(0.7, { blockerSnapshotForChunk: () => null });
  assert.equal(pending(candidate(1.4, 0)), CANDIDATE_PENDING);
});
