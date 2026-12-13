import assert from 'node:assert/strict';
import test from 'node:test';
import { finiteSnowPosition, writeSnowWakeVelocity } from '../src/editor/stylized/snow/snowWakeVelocity.js';

const position = (x, y = 0, z = 0) => ({ x, y, z });
const target = () => ({ value: [99, 99, 99], set(...value) { this.value = value; } });

test('valid movement uses elapsed simulation time', () => {
  const out = target();
  assert.equal(writeSnowWakeVelocity(out, position(1, 2, 3), position(2, 2.5, 2), 0.5, 11), true);
  assert.deepEqual(out.value, [2, 1, -2]);
});

test('missing or invalid samples clear stale wake velocity', () => {
  const out = target();
  for (const previous of [null, position(NaN), position(Infinity)]) {
    out.set(99, 99, 99);
    assert.equal(writeSnowWakeVelocity(out, previous, position(1), 0.1, 11), false);
    assert.deepEqual(out.value, [0, 0, 0]);
  }
  assert.equal(finiteSnowPosition(null), false);
  assert.equal(finiteSnowPosition(position(0)), true);
});

test('teleports and invalid time do not generate impulses', () => {
  const out = target();
  for (const dt of [0, -1, NaN, Infinity]) {
    assert.equal(writeSnowWakeVelocity(out, position(0), position(1), dt, 11), false);
    assert.deepEqual(out.value, [0, 0, 0]);
  }
  assert.equal(writeSnowWakeVelocity(out, position(0), position(11), 0.1, 11), false);
  assert.deepEqual(out.value, [0, 0, 0]);
});

test('rebase preserves velocity when both samples share the shifted origin', () => {
  const out = target();
  assert.equal(writeSnowWakeVelocity(out, position(-999, 2, 1003), position(-998, 2.5, 1002), 0.5, 11), true);
  assert.deepEqual(out.value, [2, 1, -2]);
});
