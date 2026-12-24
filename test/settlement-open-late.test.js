import test from 'node:test';
import assert from 'node:assert/strict';
import { dwellingSeed } from '../src/editor/world/settlements/view/SettlementDusk.js';

const home = (seed) => (seed * 7.31) % 1 >= 0.3;
const seeds = Array.from({ length: 1000 }, (_, index) => index / 1000);

test('someone is always home where a house is open to callers, and only there', () => {
  for (const seed of seeds) {
    const kept = dwellingSeed('tavern', seed);
    assert.ok(home(kept) && kept >= 0 && kept < 1, `${seed} -> ${kept}`);
    assert.equal(dwellingSeed('farmhouse', seed), seed);
  }
  assert.ok(seeds.some((seed) => !home(seed)));
});
