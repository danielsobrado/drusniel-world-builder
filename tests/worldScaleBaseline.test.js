import test from 'node:test';
import assert from 'node:assert/strict';
import { baseline, convertHeight } from '../scripts/world-scale-baseline.mjs';

const config = {
  terrain: { maxHeight: 48, minHeight: -16 },
  import: { azgaarVerticalExaggeration: 48, azgaarReliefExponent: 1.5, azgaarAtlasLongEdge: 2000 },
};
const terrain = { maxHeight: 48, minHeight: -16, exaggeration: 48, exponent: 1.5 };

test('baseline height mapping matches the importer: coast 0 m, Azgaar 100 ≈ 1958 m', () => {
  assert.equal(convertHeight(20, terrain), 0);
  assert.ok(Math.abs(convertHeight(100, terrain) - 1958.4) < 0.1);
  assert.ok(convertHeight(10, terrain) < 0);
});

test('baseline reports physical size, slopes and spacing that scale with width', () => {
  // Three land cells in a row, 10 px apart, on a 100 px map at 1 km per px.
  const doc = {
    info: { width: 100, height: 50 },
    settings: { distanceScale: 1, distanceUnit: 'km', heightExponent: 2 },
    pack: {
      cells: {
        h: [20, 60, 100], biome: [5, 5, 6], area: [100, 100, 100],
        p: [[0, 0], [10, 0], [20, 0]], c: [[1], [0, 2], [1]],
      },
      burgs: [{}, { i: 1, x: 0, y: 0 }, { i: 2, x: 20, y: 0 }],
    },
  };
  const full = baseline(doc, config);
  const half = baseline(doc, config, 50);
  assert.deepEqual(full.worldKm, [100, 50]);
  assert.equal(full.burgNearestKm.p50, 20);
  assert.equal(half.burgNearestKm.p50, 10);
  assert.equal(full.biomePatchSideKm.count, 2);
  assert.equal(full.azgaarOwnHeightM.max, 82 ** 2);
  assert.ok(Math.abs(half.macroSlope.max - 2 * full.macroSlope.max) < 1e-3);
});
