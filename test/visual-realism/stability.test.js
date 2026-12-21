// P11 stability tests (docs/plans/visual-realism/10-performance-2026-12-20.md, "Stability"
// and "Incremental budgets", and the P8–P12 vectors of 12-examples-2026-12-20.md).
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CATEGORY_CEILINGS_MS, PRESSURE_LADDER, PressureLadder, allowedGpuIncreaseMs, historyRejections, historyWeight,
  lodHandoff, previousRenderPosition, resolveHistory,
} from '../../src/render/realism/runtime/stability.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} ≈ ${b}`);

test('history weight vectors: .9 static, .863270511 at one pixel, .225 at reactive .75', () => {
  near(historyWeight(0), 0.9);
  near(historyWeight(1), 0.863270511);
  near(historyWeight(0, ['movingLeaves']), 0.225);
  assert.equal(historyWeight(0, ['stable', 'spark']), 0, 'the strongest response wins');
});

test('depth, normal, alpha and structural rejections; 10 m against 10.11 m rejects', () => {
  assert.deepEqual(historyRejections({ clipW: 1, uv: [0.5, 0.5], zPred: 10, zHistory: 10.11 }), ['depth']);
  assert.deepEqual(historyRejections({ clipW: 1, uv: [0.5, 0.5], zPred: 10, zHistory: 10.09 }), []);
  assert.deepEqual(historyRejections({ clipW: -1, uv: [1.2, 0.5] }), ['w', 'uv']);
  assert.deepEqual(historyRejections({ clipW: 1, normalDot: 0.8, alphaChange: 0.2, cameraCut: true }), ['cameraCut', 'normal', 'alpha']);
  assert.ok(historyRejections({ clipW: 1, missing: true }).includes('missing'));
});

test('flat history is stable, sudden motion falls back to current, pre-exposure is corrected', () => {
  const flat = [0.4, 0.4, 0.4];
  assert.deepEqual(resolveHistory(flat, flat, Array(9).fill(flat), historyWeight(0)), flat);
  const current = [0.2, 0.3, 0.4];
  const outlier = resolveHistory(current, [5, 5, 5], [current, [0.25, 0.35, 0.45]], historyWeight(0));
  outlier.forEach((v, c) => assert.ok(v <= 0.45 + 1e-12 && v >= current[c] - 1e-12), 'clamped to the neighbourhood');
  const fast = resolveHistory(current, [0.25, 0.35, 0.45], [current, [0.25, 0.35, 0.45]], historyWeight(200));
  fast.forEach((v, c) => near(v, current[c], 1e-3));
  const exposed = resolveHistory([0.5, 0.5, 0.5], [0.25, 0.25, 0.25], [[0, 0, 0], [1, 1, 1]], 1, 2);
  assert.deepEqual(exposed, [0.5, 0.5, 0.5]);
  assert.deepEqual(previousRenderPosition([1, 2, 3], [4096, 0, 0], [0, 0, 0]), [4097, 2, 3]);
});

test('complementary LOD thresholds: exactly one of source and replacement draws', () => {
  for (let i = 0; i < 1000; i += 1) {
    const u = (i + 0.5) / 1000;
    for (const fade of [0, 0.3, 0.5, 1]) {
      const h = lodHandoff(u, fade);
      assert.equal(h.source !== h.replacement, true);
    }
  }
  assert.deepEqual(lodHandoff(0.1, 0.9, false), { source: true, replacement: false }, 'old geometry kept');
});

test('budget arithmetic: 3.50 ms ceiling, 2.4666667 ms left at 14.20 ms, a 16.8 ms candidate fails', () => {
  near(Object.values(CATEGORY_CEILINGS_MS).reduce((a, b) => a + b, 0), 3.5);
  near(allowedGpuIncreaseMs(14.2), 2.4666667, 1e-7);
  assert.ok(16.8 - 14.2 > allowedGpuIncreaseMs(14.2));
  assert.equal(allowedGpuIncreaseMs(17), 0, 'a pre-existing miss stays a miss');
});

test('pressure ladder: in order, skipping irrelevant items, recovery after 120 calm frames, frozen A/B', () => {
  const ladder = new PressureLadder({ memoryLimit: 100 });
  assert.deepEqual(ladder.frame(120).steps, [PRESSURE_LADDER[0]]);
  ladder.frame(120, true, step => step !== 'dropLiveCube');
  ladder.frame(120, true, step => step !== 'dropLiveCube');
  assert.ok(!ladder.active(step => step !== 'dropLiveCube').includes('dropLiveCube'));
  const depth = ladder.step;
  for (let i = 0; i < 119; i += 1) ladder.frame(70);
  assert.equal(ladder.step, depth);
  ladder.frame(70);
  assert.equal(ladder.step, depth - 1, 'one step back');
  ladder.frame(80);
  const frozen = new PressureLadder({ memoryLimit: 100 });
  frozen.frozen = true;
  assert.equal(frozen.frame(150).forcedLoss, true);
  assert.equal(frozen.step, 0);
});
