import assert from 'node:assert/strict';
import test from 'node:test';

import { DuneCalm, desertDunes } from '../src/editor/world/DesertDunes.js';

const METERS_PER_CELL = 2;

function survey(seed) {
  let low = Infinity, high = -Infinity, steepest = 0, sum = 0, count = 0;
  for (let x = -900; x < 900; x += 3) for (let z = -900; z < 900; z += 30) {
    const here = desertDunes(x, z, seed);
    const slope = Math.hypot(desertDunes(x + 1, z, seed) - here, desertDunes(x, z + 1, seed) - here) / METERS_PER_CELL;
    low = Math.min(low, here); high = Math.max(high, here); steepest = Math.max(steepest, slope); sum += here; count++;
  }
  return { low, high, steepest, mean: sum / count };
}

test('dunes stand on the skyline, no steeper than sand can lie, on any seed', () => {
  for (const seed of [1, 42, 9001]) {
    const { low, high, steepest, mean } = survey(seed);
    assert.ok(high - low > 9, `seed ${seed}: ${high - low} m`);
    assert.ok(steepest < 0.7, `seed ${seed}: slope ${steepest}`);
    assert.ok(Math.abs(mean) < 1.5, `seed ${seed}: mean ${mean}`);
  }
});

test('dunes are deterministic and end where the desert does', () => {
  assert.equal(desertDunes(123, -456, 7), desertDunes(123, -456, 7));
  assert.equal(desertDunes(123, -456, 7, 0), 0);
});

test('the ground stays level round every town, across its bucket borders too', () => {
  const calm = new DuneCalm([[-5, 10], [5000, 5000]]);
  assert.equal(calm.openness(-5, 10), 0);
  assert.equal(calm.openness(100, 90), 0);
  assert.ok(calm.openness(300, 10) > 0 && calm.openness(300, 10) < 1);
  assert.equal(calm.openness(1500, 1500), 1);
  assert.equal(new DuneCalm([]).openness(0, 0), 1);
});
