import assert from 'node:assert/strict';
import test from 'node:test';
import { BakedPolylineIndex, nearestBakedSegment } from '../src/editor/world/mountains/BakedPolylineIndex.js';

const bounds = { originX: -4096, originZ: -4096, maxX: 4096, maxZ: 4096, spacingMeters: 32 };
const scratch = {};

test('indexed polyline distances and segment ties match brute force within each influence radius', () => {
  const features = [
    { radius: 180, points: [[-10000, -100], [10000, -100]] },
    { radius: 300, points: [[-3000, 1000], [0, 1000], [0, 1000], [3000, 1000]] },
    { radius: 450, points: [[-8000, -8000], [8000, 8000], [8000, -8000]] },
    { radius: 600, points: [[-4096, -4096], [-4096, 4096]] },
  ];
  const index = new BakedPolylineIndex(features, (feature) => feature.radius, bounds);
  for (let x = -4096; x <= 4096; x += 64) {
    for (let z = -4096; z <= 4096; z += 64) {
      const expected = index.groups.map(group => ({
        index: group.index, ...nearestBakedSegment(x, z, group, scratch),
      })).filter(hit => hit.distance < features[hit.index].radius);
      const actual = index.candidates(x, z).map(group => ({
        index: group.index, ...nearestBakedSegment(x, z, group, scratch),
      })).filter(hit => hit.distance < features[hit.index].radius);
      assert.deepEqual(actual, expected);
    }
  }
  assert.ok(index.candidates(4096, -4096).length < features.length);
});

test('long polylines only visit local segments and preserve original vertex ordering', () => {
  const points = Array.from({ length: 1001 }, (_, i) => [-5000 + i * 10, 0]);
  const index = new BakedPolylineIndex([{ points, radius: 120 }], (feature) => feature.radius, bounds);
  const candidates = index.candidates(0, 0);
  assert.equal(candidates.length, 1);
  assert.ok(candidates[0].segments.length < 100);
  const hit = nearestBakedSegment(0, 0, candidates[0], scratch);
  assert.equal(hit.distance, 0);
  assert.equal(hit.segment, 499);
  assert.equal(hit.t, 1);
  assert.deepEqual(index.candidates(0, 4096), []);
});
