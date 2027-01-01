import assert from 'node:assert/strict';
import test from 'node:test';
import { clearGround, followGround } from '../src/editor/world/settlements/paving/pavingClearance.js';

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

test('a slab that strays from a step in the ground is cut to follow it, and its neighbours stay joined', () => {
  const step = (x) => (x < 1 ? 0 : Math.min(0.7, (x - 1) * 1.4)), laid = { ...slab(step), edges: [0, 1, 1, 0] };
  const middle = () => Math.min(...Array.from({ length: laid.indices.length / 3 }, (_, at) => {
    const [x, y] = [0, 1].map((axis) => [0, 1, 2].reduce((sum, corner) => sum + laid.positions[laid.indices[at * 3 + corner] * 3 + axis] / 3, 0));
    return y - step(x);
  }));
  const most = () => Math.max(...Array.from({ length: laid.indices.length / 3 }, (_, at) => {
    const [x, y] = [0, 1].map((axis) => [0, 1, 2].reduce((sum, corner) => sum + laid.positions[laid.indices[at * 3 + corner] * 3 + axis] / 3, 0));
    return y - step(x);
  }));
  const before = most();
  for (const part of followGround(laid, step, { low: 0.03, high: 0.09 })) void part;
  assert.ok(most() < before / 2 && middle() > 0, `${before} to ${most()}`);
  assert.equal(laid.edges.length, laid.positions.length / 3);
  let area = 0;
  const sides = new Map();
  for (let at = 0; at < laid.indices.length; at += 3) {
    const corners = laid.indices.slice(at, at + 3), [a, b, c] = corners.map((i) => [laid.positions[i * 3], laid.positions[i * 3 + 2]]);
    const own = ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
    assert.ok(own < 0, 'a slab is turned over');
    area -= own;
    corners.forEach((corner, i) => { const side = [corner, corners[(i + 1) % 3]].sort((x, y) => x - y).join(); sides.set(side, (sides.get(side) ?? 0) + 1); });
  }
  assert.ok(Math.abs(area - 4) < 1e-9, `${area}`);
  const open = [...sides].filter(([, count]) => count === 1).map(([side]) => side.split(',').map(Number));
  for (const side of open) assert.ok([0, 2].some((axis) => laid.positions[side[0] * 3 + axis] === laid.positions[side[1] * 3 + axis] && [0, 2, -2].includes(laid.positions[side[0] * 3 + axis])), 'a crack inside the slab');
});
