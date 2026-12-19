import assert from 'node:assert/strict';
import test from 'node:test';
import { ReflectionGpuPressure } from '../src/render/reflections/ReflectionGpuPressure.js';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';

function deferredQueue() {
  let resolve, reject, calls = 0;
  const queue = { onSubmittedWorkDone() {
    calls++;
    return new Promise((done, fail) => { resolve = done; reject = fail; });
  } };
  return { queue, resolve: () => resolve(), reject: () => reject(new Error('queue lost')), get calls() { return calls; } };
}

async function settle() { for (let i = 0; i < 6; i++) await Promise.resolve(); }

test('reflection GPU pressure admits only one outstanding fence per live queue', async () => {
  let now = 0;
  const q = deferredQueue();
  const renderer = { backend: { isWebGPUBackend: true, device: { queue: q.queue } } };
  const pressure = new ReflectionGpuPressure(renderer, () => now);
  pressure.submitted();
  pressure.submitted();
  assert.equal(q.calls, 1);
  assert.equal(pressure.busy, true);
  now = 12;
  q.resolve();
  await settle();
  assert.equal(pressure.busy, false);
  assert.equal(pressure.latencyMs, 12);
});

test('obsolete reflection queue completion cannot clear a new device fence', async () => {
  let now = 0;
  const old = deferredQueue(), current = deferredQueue();
  const renderer = { backend: { isWebGPUBackend: true, device: { queue: old.queue } } };
  const pressure = new ReflectionGpuPressure(renderer, () => now);
  pressure.submitted();
  renderer.backend.device = { queue: current.queue };
  assert.equal(pressure.busy, false);
  now = 10;
  pressure.submitted();
  now = 20;
  old.resolve();
  await settle();
  assert.equal(pressure.busy, true);
  assert.equal(pressure.latencyMs, 0);
  now = 25;
  current.resolve();
  await settle();
  assert.equal(pressure.busy, false);
  assert.equal(pressure.latencyMs, 15);
});

test('obsolete queue rejection and disposed completion do not pollute current counters', async () => {
  const old = deferredQueue(), current = deferredQueue();
  const renderer = { backend: { isWebGPUBackend: true, device: { queue: old.queue } } };
  const pressure = new ReflectionGpuPressure(renderer, () => 10);
  const errors = PerfCounters.get('reflectionGpuQueueErrors');
  pressure.submitted();
  renderer.backend.device = { queue: current.queue };
  pressure.submitted();
  old.reject();
  await settle();
  assert.equal(pressure.busy, true);
  assert.equal(PerfCounters.get('reflectionGpuQueueErrors'), errors);
  pressure.dispose();
  assert.equal(pressure.busy, false);
  pressure.submitted();
  assert.equal(current.calls, 1, 'a disposed pressure admits no new fence');
  current.reject();
  await settle();
  assert.equal(PerfCounters.get('reflectionGpuQueueErrors'), errors);
});

test('current queue rejection releases its fence and reports the failure', async () => {
  const q = deferredQueue();
  const renderer = { backend: { isWebGPUBackend: true, device: { queue: q.queue } } };
  const pressure = new ReflectionGpuPressure(renderer);
  const errors = PerfCounters.get('reflectionGpuQueueErrors');
  pressure.submitted();
  const { promise } = pressure.pending;
  q.reject();
  // The pending promise reports completion, never failure: awaiting it must
  // not throw into callers that only want to know the fence has cleared.
  await promise;
  await settle();
  assert.equal(pressure.busy, false);
  assert.equal(PerfCounters.get('reflectionGpuQueueErrors'), errors + 1);
});
