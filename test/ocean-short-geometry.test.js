import assert from 'node:assert/strict';
import test from 'node:test';
import { oceanGeometryEdgeWeight, oceanShortGeometrySpacing, resolveOceanMesh } from '../src/editor/water/OceanMeshPolicy.js';
import { resolveOffshoreFft } from '../src/editor/water/fft/OceanFftConfig.js';

const settings = resolveOffshoreFft({ enabled: true, geometry: { enabled: true },
  mesh: { enabled: true, shortWaveGeometry: true } });

test('short-wave geometry is explicitly opt-in and limited to supported mesh tiers', () => {
  assert.equal(oceanShortGeometrySpacing(settings, 'high', 64, 128), 2 / Math.SQRT2);
  assert.equal(oceanShortGeometrySpacing(settings, 'ultra', 64, 128), 2 / Math.SQRT2);
  assert.equal(oceanShortGeometrySpacing(settings, 'medium', 64, 128), null);
  assert.equal(oceanShortGeometrySpacing(settings, 'high', 129, 128), null);
  assert.equal(oceanShortGeometrySpacing(resolveOffshoreFft({ enabled: true }), 'high', 64, 128), null);
  assert.throws(() => resolveOceanMesh({ shortWaveGeometry: 1 }));
  assert.throws(() => resolveOceanMesh({ shortWaveMaxHeightMeters: 0.6 }));
});

test('the entire boundary fan remains unchanged and the next cell fades symmetrically', () => {
  for (const segments of [4, 64, 128]) {
    const cell = 1 / segments;
    for (const u of [0, cell / 2, cell]) {
      assert.equal(oceanGeometryEdgeWeight(u, 0.5, segments), 0);
      assert.equal(oceanGeometryEdgeWeight(1 - u, 0.5, segments), 0);
      assert.equal(oceanGeometryEdgeWeight(0.5, u, segments), 0);
    }
    assert.equal(oceanGeometryEdgeWeight(cell * 1.5, 0.5, segments), 0.5);
    assert.equal(oceanGeometryEdgeWeight(cell * 2, 0.5, segments), 1);
  }
});
