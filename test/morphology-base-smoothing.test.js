import test from 'node:test';
import assert from 'node:assert/strict';
import { smoothTent } from '../src/editor/world/mountains/AzgaarConstrainedMorphology.js';

test('smoothTent turns a flat-cell cliff step into a monotonic slope', () => {
  const step = (x) => (x < 0 ? 700 : 1000); // two Azgaar cells, a 300 m cliff at x = 0
  const profile = [];
  for (let x = -2000; x <= 2000; x += 100) profile.push(smoothTent(step, x, 0, 770));
  assert.equal(profile[0], 700);
  assert.equal(profile.at(-1), 1000);
  for (let i = 1; i < profile.length; i += 1) {
    assert.ok(profile[i] >= profile[i - 1], 'slope never turns back');
    assert.ok(profile[i] - profile[i - 1] <= 300 * 3 / 9 + 1e-9, 'no tap jumps more than its tent weight');
  }
  assert.equal(smoothTent(() => 512, 10, 20, 770), 512, 'flat ground stays flat');
});
