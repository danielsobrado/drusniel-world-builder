import assert from 'node:assert/strict';
import test from 'node:test';
import { GpuPassProfiler } from '../src/editor/performance/qa/GpuPassProfiler.js';

function fixture() {
  const events = [], gates = [];
  const backend = { device: {}, isWebGPUBackend: true, trackTimestamp: true,
    beginRender() {}, beginCompute() {}, finishCompute() {},
    getTimestampUID: group => group.uid, hasTimestampQuery: () => true,
    getTimestamp: uid => uid.startsWith('c:') ? 3 : 2,
  };
  const renderer = { backend, resolveTimestampsAsync(type) {
    assert.equal(backend.trackTimestamp, true);
    events.push(type);
    return new Promise(resolve => gates.push(resolve));
  } };
  const profiler = new GpuPassProfiler(renderer, { requested: true, sampleEvery: 1, computeTimings: true });
  function frame() {
    profiler.beginFrame(100);
    profiler.markScope('world');
    backend.beginRender({ uid: 'r:1', id: 1 });
    const node = { uid: 'c:1', name: 'snow-step' };
    backend.beginCompute(node); backend.finishCompute(node);
    profiler.endFrame();
  }
  return { profiler, backend, events, gates, frame };
}

test('one pending batch resolves render and compute sequentially and keeps totals separate', async () => {
  const f = fixture();
  f.frame();
  assert.deepEqual(f.events, ['render']);
  assert.equal(f.backend.trackTimestamp, false);
  f.profiler.beginFrame(101);
  assert.equal(f.profiler.active, false);
  f.gates.shift()();
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(f.events, ['render', 'compute']);
  assert.equal(f.backend.trackTimestamp, false);
  f.gates.shift()();
  await f.profiler.pending;
  assert.equal(f.profiler.latestSample.totalMs, 2);
  assert.equal(f.profiler.latestComputeSample.totalMs, 3);
  assert.equal(f.profiler.report().compute.total.avgMs, 3);
  f.profiler.dispose();
});

test('reset while resolving drains compute but rejects old generation publication', async () => {
  const f = fixture();
  f.frame(); f.profiler.reset();
  f.gates.shift()();
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(f.events, ['render', 'compute']);
  f.gates.shift()();
  await f.profiler.pending;
  assert.equal(f.profiler.latestSample, null);
  assert.equal(f.profiler.latestComputeSample, null);
  f.profiler.dispose();
});
