import test from 'node:test';
import assert from 'node:assert/strict';
import { instrumentMaterialBinding } from '../src/editor/performance/qa/MaterialBindingTelemetry.js';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';

test('disabled material diagnostics preserve callback identity and avoid clock reads', () => {
  const read = value => value;
  assert.equal(instrumentMaterialBinding('terrain.texture', read, false, () => { throw Error('clock'); }), read);
});

test('material reader diagnostics preserve receiver, arguments and exact object identity', () => {
  PerfCounters.reset();
  const ticks = [1, 1.5, 2, 3];
  const clock = () => ticks.shift();
  const receiver = { value: {} };
  const read = function (a, b) { assert.equal(a, 2); assert.equal(b, 3); return this.value; };
  const a = instrumentMaterialBinding('terrain.texture', read, true, clock);
  const b = instrumentMaterialBinding('water.uniform', read, true, clock);
  assert.equal(a.call(receiver, 2, 3), receiver.value);
  assert.equal(b.call(receiver, 2, 3), receiver.value);
  assert.equal(PerfCounters.get('materialBinding.terrain.texture.calls'), 1);
  assert.equal(PerfCounters.get('materialBinding.terrain.texture.cpuMs'), 0.5);
  assert.equal(PerfCounters.get('materialBinding.water.uniform.calls'), 1);
  assert.equal(PerfCounters.get('materialBinding.water.uniform.cpuMs'), 1);
});

test('failed reads remain visible to callers and diagnostics count the attempt', () => {
  PerfCounters.reset();
  const failure = new Error('read failed');
  const ticks = [0, 0.25];
  const read = instrumentMaterialBinding('terrain.pattern', () => { throw failure; }, true, () => ticks.shift());
  assert.throws(read, error => error === failure);
  assert.equal(PerfCounters.get('materialBinding.terrain.pattern.calls'), 1);
  assert.equal(PerfCounters.get('materialBinding.terrain.pattern.cpuMs'), 0.25);
});
