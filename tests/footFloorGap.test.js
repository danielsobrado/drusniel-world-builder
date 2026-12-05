import assert from 'node:assert/strict';
import test from 'node:test';
import { footFloorGap } from '../scripts/lib/foot-floor-gap.mjs';
import { WSC_MATERIAL_FAMILIES } from '../src/editor/performance/qa/wscDiagnosticModes.js';

test('the gap compares a prop just above its contact edge with the floor just below', () => {
  const width = 2, height = 12;
  const family = new Uint8Array(width * height * 3), final = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const prop = y < 6 && x === 0, i = (y * width + x) * 3;
    family.set((prop ? WSC_MATERIAL_FAMILIES.shrub : x === 0 ? WSC_MATERIAL_FAMILIES.terrain : WSC_MATERIAL_FAMILIES.water).rgb, i);
    final.fill(prop ? 40 : 80, i, i + 3);
  }
  const gap = footFloorGap(final, family, width, height);
  assert.equal(gap.edges, 1, 'one column has a shrub standing on terrain; water is no floor');
  assert.ok(Math.abs(gap.foot - 40) < 1e-6 && Math.abs(gap.floor - 80) < 1e-6);
  assert.ok(Math.abs(gap.ratio - 0.5) < 1e-6);
});
