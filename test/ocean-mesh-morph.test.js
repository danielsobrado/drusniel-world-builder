import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRefinedOceanMesh } from '../src/editor/water/OceanMeshTopology.js';
import { advanceOceanMorph, morphOceanVertex, oceanMorphWeight } from '../src/editor/water/OceanMeshMorph.js';
import { sampleRefinedOceanHeight } from '../src/editor/water/OceanMeshContact.js';
import { resolveOceanMesh } from '../src/editor/water/OceanMeshPolicy.js';

test('collapsed refined topology reproduces the coarse PlaneGeometry diagonal without inversion', () => {
  for (const n of [1, 2, 8, 64]) {
    const { indices, uvs } = buildRefinedOceanMesh(n, n * 2);
    for (const w of [0, 0.01, 0.25, 0.5, 1]) {
      const points = Array.from({ length: uvs.length / 2 }, (_, i) => morphOceanVertex(uvs[2 * i], uvs[2 * i + 1], n, w));
      let area = 0, nondegenerate = 0;
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = [...indices.subarray(i, i + 3)].map(index => points[index]);
        const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        assert.ok(w === 0 ? cross >= -1e-12 : cross > 0);
        area += cross / 2;
        if (cross > 1e-12) {
          nondegenerate++;
          if (w === 0) {
            assert.ok(Math.max(...[a,b,c].map(p => p[0])) - Math.min(...[a,b,c].map(p => p[0])) <= 1 / n + 1e-12);
            const sorted = [a,b,c].map(p => p.map(v => Math.round(v * n))).sort((a,b) => a[0]-b[0] || a[1]-b[1]);
            assert.ok(sorted[2][0] === sorted[0][0]+1 && sorted[2][1] === sorted[0][1]+1);
          }
        }
      }
      assert.ok(Math.abs(area - 1) < 1e-8);
      assert.equal(nondegenerate, w === 0 ? 2 * n * n : indices.length / 3);
    }
  }
});

test('morph clock is bounded, reversible and smooth at endpoints', () => {
  const duration = resolveOceanMesh().morphSeconds;
  assert.equal(advanceOceanMorph(0, true, 10, duration), 0.25);
  assert.equal(advanceOceanMorph(0.5, false, 0.1, duration), 0.25);
  assert.equal(advanceOceanMorph(0.5, true, -1, duration), 0.5);
  assert.equal(advanceOceanMorph(0.95, true, 0.1, duration), 1);
  assert.equal(advanceOceanMorph(0.05, false, 0.1, duration), 0);
  assert.equal(oceanMorphWeight(0), 0);
  assert.equal(oceanMorphWeight(0.5), 0.5);
  assert.equal(oceanMorphWeight(1), 1);
  assert.throws(() => resolveOceanMesh({ morphSeconds: 0 }));
});

test('contact interpolation follows intermediate collapsed triangles', () => {
  const plane = (u, v) => 2 * u - 3 * v + 1;
  for (const weight of [0.01, 0.1, 0.5, 1]) {
    for (let i = 13; i < 87; i += 3) for (let j = 13; j < 87; j += 3) {
      const u = i / 100, v = j / 100;
      assert.ok(Math.abs(sampleRefinedOceanHeight(u, v, 8, plane, weight) - plane(u, v)) < 1e-8);
    }
  }
  assert.equal(sampleRefinedOceanHeight(0.5, 0.5, 8, plane, 0), 0);
});
