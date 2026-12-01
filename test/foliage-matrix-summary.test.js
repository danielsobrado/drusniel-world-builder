import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateFoliageRows, foliageSummaryRows } from '../scripts/lib/foliage-matrix-summary.mjs';

const baseline = { luminanceP10: 0.1, luminanceP50: 0.2, luminanceP90: 0.5,
  meanSrgbSaturation: 0.4, topMinusBottomLuminance: 0.2, highlightClipFraction: 0.1, shadowClipFraction: 0.05 };
const delta = { ...baseline, luminanceP10: 0.02, luminanceP50: 0.01, luminanceP90: 0.05,
  meanSrgbSaturation: 0.02, topMinusBottomLuminance: -0.01, highlightClipFraction: 0, shadowClipFraction: -0.01 };
const active = Object.fromEntries(Object.keys(baseline).map(key => [key, baseline[key] + delta[key]]));
const noise = Object.fromEntries(Object.keys(baseline).map(key => [key, 0.001]));

test('P90 uses its own baseline and clipping reports absolute fraction as well as change', () => {
  const rows = foliageSummaryRows('run', { regions: [{ id:'crown', baseline, aaMaxAbsoluteDelta:noise,
    shots:[{ id:'variant', delta, metrics:active }] }] });
  const [result] = aggregateFoliageRows(rows);
  assert.equal(result.relative.luminanceP90.mean, 0.1);
  assert.ok(Math.abs(result.relative.luminanceP10.mean - 0.2) < 1e-12);
  assert.equal(result.highlightClip.absolute, 0.1);
  assert.equal(result.highlightClip.delta, 0);
  assert.equal(result.baselineContrast.mean, 5);
  assert.ok(Math.abs(result.activeContrast.mean - 0.55 / 0.12) < 1e-12);
  assert.equal(result.movedRegions, 1);
});

test('undefined relative denominators are excluded and counts are reported', () => {
  const row = { variant:'variant', baseline:{...baseline,luminanceP10:0}, delta, active, noise };
  const [result] = aggregateFoliageRows([row]);
  assert.deepEqual(result.relative.luminanceP10,{mean:null,count:0});
  assert.deepEqual(result.baselineContrast,{mean:null,count:0});
});

test('invalid or inconsistent metrics fail instead of silently biasing averages', () => {
  assert.throws(() => foliageSummaryRows('run',{regions:[{id:'crown',baseline,aaMaxAbsoluteDelta:noise,
    shots:[{id:'variant',delta,metrics:{...active,luminanceP90:0.9}}]}]}));
});
