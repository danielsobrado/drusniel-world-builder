import test from 'node:test';
import assert from 'node:assert/strict';
import { createPipelineMissRecorder } from '../src/render/PipelineMissRecorder.js';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';

test('miss durations preserve return values, receiver and original exceptions', () => {
  PerfCounters.reset();
  const ticks = [1, 4, 5, 12];
  const recorder = createPipelineMissRecorder({ counters: PerfCounters, clock: () => ticks.shift() });
  const receiver = { value: {} };
  const error = Error('compile');
  assert.equal(recorder.measure('canvas', 'terrain', 'late', function (a) {
    assert.equal(a, 42); return this.value;
  }, receiver, [42]), receiver.value);
  assert.throws(() => recorder.measure('canvas', 'terrain', 'late', () => { throw error; }, null, []), e => e === error);
  assert.equal(PerfCounters.get('renderPipelineMiss:canvas:terrain:late'), 2);
  assert.equal(PerfCounters.get('renderPipelineMissCpuMs:canvas:terrain:late'), 10);
});

test('miss counts and duration use the same bounded key and overflow policy', () => {
  PerfCounters.reset();
  let time = 0;
  const recorder = createPipelineMissRecorder({ counters: PerfCounters, clock: () => time++, maxKeys: 1 });
  for (const family of ['terrain', 'water', 'tree', 'terrain']) {
    recorder.measure('canvas', family, 'late', () => {}, null, []);
  }
  assert.equal(PerfCounters.get('renderPipelineMiss:canvas:terrain:late'), 2);
  assert.equal(PerfCounters.get('renderPipelineMissCpuMs:canvas:terrain:late'), 2);
  assert.equal(PerfCounters.get('renderPipelineMiss:overflow'), 2);
  assert.equal(PerfCounters.get('renderPipelineMissCpuMs:overflow'), 2);
  assert.equal(Object.keys(PerfCounters.snapshot()).length, 4);
});
