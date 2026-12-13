import assert from 'node:assert/strict';
import test from 'node:test';
import { SnowDeformDispatch } from '../src/editor/stylized/deformation/SnowDeformDispatch.js';

const forward = { name: 'A to B' };
const reverse = { name: 'B to A' };
const copy = { name: 'copy B to A' };

test('control always publishes A after two ordered dispatches', () => {
  const dispatch = new SnowDeformDispatch({ forward, copy });
  const calls = [];
  const renderer = { compute: node => calls.push(node) };
  assert.equal(dispatch.units, 2);
  assert.equal(dispatch.step(renderer), 0);
  assert.equal(dispatch.step(renderer), 0);
  assert.deepEqual(calls, [forward, copy, forward, copy]);
});

test('candidate alternates complete destination fields with one dispatch each', () => {
  const dispatch = new SnowDeformDispatch({ forward, reverse });
  const calls = [];
  const renderer = { compute: node => calls.push(node) };
  assert.equal(dispatch.units, 1);
  assert.equal(dispatch.step(renderer), 1);
  assert.equal(dispatch.step(renderer), 0);
  assert.equal(dispatch.step(renderer), 1);
  assert.deepEqual(calls, [forward, reverse, forward]);
});

test('failed candidate submission does not advance the published index', () => {
  const dispatch = new SnowDeformDispatch({ forward, reverse });
  const fail = { compute: () => { throw new Error('submission failed'); } };
  assert.throws(() => dispatch.step(fail), /submission failed/);
  assert.equal(dispatch.front, 0);
  assert.equal(dispatch.step({ compute: () => {} }), 1);
  assert.throws(() => dispatch.step(fail), /submission failed/);
  assert.equal(dispatch.front, 1);
});

test('failed control copy does not report a completed step', () => {
  const dispatch = new SnowDeformDispatch({ forward, copy });
  assert.throws(() => dispatch.step({ compute: node => {
    if (node === copy) throw new Error('copy failed');
  } }), /copy failed/);
  assert.equal(dispatch.front, 0);
});

test('rejects ambiguous or incomplete kernel sets', () => {
  for (const kernels of [{ forward }, { forward, reverse, copy }, { reverse }]) {
    assert.throws(() => new SnowDeformDispatch(kernels), /requires/);
  }
});

test('alternate kernel preserves publication and copy semantics', () => {
  const tile = { name: 'tile' };
  const calls = [];
  const renderer = { compute: node => calls.push(node) };
  const control = new SnowDeformDispatch({ forward, copy });
  assert.equal(control.step(renderer, tile), 0);
  assert.deepEqual(calls, [tile, copy]);
  calls.length = 0;
  const pingPong = new SnowDeformDispatch({ forward, reverse });
  assert.equal(pingPong.step(renderer, tile), 1);
  assert.equal(pingPong.step(renderer), 0);
  assert.deepEqual(calls, [tile, reverse]);
});
