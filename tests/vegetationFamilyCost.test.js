import assert from 'node:assert/strict';
import test from 'node:test';
import { familyCosts } from '../scripts/lib/vegetation-family-cost.mjs';

test('a family costs the all-drawn median minus its hidden median, pooled over rounds', () => {
  const result = familyCosts([
    { hidden: null, totals: [5, 6, 7] },
    { hidden: 'trees', totals: [3, 4] },
    { hidden: 'bushes', totals: [5.5] },
    { hidden: 'trees', totals: [3, 9] },
    { hidden: null, totals: [6] },
  ]);
  assert.equal(result.allMs, 6);
  assert.equal(result.samples, 4);
  assert.deepEqual(result.families.trees, { costMs: 2.5, samples: 4 });
  assert.deepEqual(result.families.bushes, { costMs: 0.5, samples: 1 });
});
