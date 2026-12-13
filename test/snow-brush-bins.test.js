import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSnowBrushBins, SNOW_BRUSH_BIN_TEXELS, SNOW_BRUSH_REACH_SCALE } from '../src/editor/stylized/deformation/SnowBrushBins.js';

const size = 512, window = 32, axis = size / SNOW_BRUSH_BIN_TEXELS;
const create = () => new Uint32Array(axis * axis * 4);
const brush = (x, z, radius = 0.24, elongation = 1.6) => ({ x, z, radius, elongation });
const ids = (bins, x, z) => {
  const base = (z * axis + x) * 4;
  return Array.from({ length: bins[base + 2] }, (_, i) => (bins[base + Math.floor(i / 8)] >>> ((i % 8) * 4)) & 15);
};

test('all sixteen overlapping brushes are packed in original order without overflow', () => {
  const bins = buildSnowBrushBins(Array.from({ length: 16 }, () => brush(1, 1)), 0, 0, size, window, create());
  assert.deepEqual(ids(bins, 0, 0), Array.from({ length: 16 }, (_, i) => i));
  assert.deepEqual(ids(bins, 8, 8), []);
});

test('conservative bin bounds include every eligible texel across seams and rebases', () => {
  for (const [cx, cz] of [[0, 0], [-32.0625, 15.9375], [1000000.125, -900000.0625]]) {
    const brushes = [brush(cx, cz), brush(cx - 1.9, cz + 2.1, 0.8, 2.2), brush(cx + 15.9, cz - 15.9, 0.5, 1), brush(cx + 0.01, cz - 0.01, 0.0011, 0.2)];
    const bins = buildSnowBrushBins(brushes, cx, cz, size, window, create());
    assert.ok(bins);
    for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
      const wx = (x + 0.5) * window / size, wz = (z + 0.5) * window / size;
      const list = ids(bins, Math.floor(x / SNOW_BRUSH_BIN_TEXELS), Math.floor(z / SNOW_BRUSH_BIN_TEXELS));
      for (let i = 0; i < brushes.length; i++) {
        const b = brushes[i];
        const dx = wx - b.x, dz = wz - b.z;
        const reach = b.radius * Math.max(b.elongation, 1) * SNOW_BRUSH_REACH_SCALE;
        if (Math.abs(dx - Math.round(dx / window) * window) <= reach && Math.abs(dz - Math.round(dz / window) * window) <= reach) assert.ok(list.includes(i));
      }
    }
  }
});

test('oversized, invalid, distant or excessive brushes fall back to the full loop', () => {
  for (const brushes of [[brush(0, 0, 20)], [brush(0, 0, NaN)], [brush(100, 0)], Array.from({ length: 17 }, () => brush(0, 0))]) {
    assert.equal(buildSnowBrushBins(brushes, 0, 0, size, window, create()), null);
  }
});

test('reused bins clear removed brushes and skip ineffective radii', () => {
  const bins = create();
  buildSnowBrushBins([brush(1, 1)], 0, 0, size, window, bins);
  assert.ok(ids(bins, 0, 0).length);
  buildSnowBrushBins([brush(1, 1, 0)], 0, 0, size, window, bins);
  assert.ok(bins.every(v => v === 0));
});
