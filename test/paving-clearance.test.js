import assert from 'node:assert/strict';
import test from 'node:test';
import { clearGround } from '../src/editor/world/settlements/paving/pavingClearance.js';

const slab = (heightAt) => ({
  positions: [[0, 0], [2, 0], [2, 2], [0, 2]].flatMap(([x, z]) => [x, heightAt(x, z) + 0.06, -z]),
  indices: [0, 1, 2, 0, 2, 3],
});
const heights = ({ positions }) => [1, 4, 7, 10].map((at) => positions[at]);

test('a slab over a crest rises until the crest is under it, and one on a plain slope stays', () => {
  const crest = (x) => 0.2 - Math.abs(x - 1) * 0.2;
  const over = slab(crest);
  for (const step of clearGround(over, crest, 0.03)) void step;
  for (const height of heights(over)) assert.ok(height >= 0.23 - 1e-9, `${height}`);

  const slope = (x, z) => x * 0.5 - z * 0.2;
  const plain = slab(slope), before = heights(plain);
  for (const step of clearGround(plain, slope, 0.03)) void step;
  assert.deepEqual(heights(plain), before);
});

test('a terrace wall is no crest: the paving is left as it lies', () => {
  const wall = (x) => (x > 0.5 && x < 1.5 ? 3 : 0);
  const by = slab(wall), before = heights(by);
  for (const step of clearGround(by, wall, 0.03)) void step;
  assert.deepEqual(heights(by), before);
});
