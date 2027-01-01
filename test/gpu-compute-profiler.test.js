import assert from 'node:assert/strict';
import test from 'node:test';
import { GpuPassProfiler } from '../src/editor/performance/qa/GpuPassProfiler.js';

function fixture() {
  let read;
  const readback = new Promise(resolve => { read = resolve; });
  const backend = { device: {}, isWebGPUBackend: true, hasTimestamp: true,
    beginRender() { this.kind = 2; }, beginCompute() { this.kind = 3; }, finishCompute() {},
    beginTimer: () => ({}), endTimer() { const delta = this.kind; return readback.then(() => ({ delta })); },
  };
  const renderer = { backend };
  const profiler = new GpuPassProfiler(renderer, { requested: true, sampleEvery: 1, computeTimings: true });
  function frame() {
    profiler.beginFrame(100);
    profiler.markScope('world');
    backend.beginRender({ id: 1 });
    const node = { name: 'snow-step' };
    backend.beginCompute(node); backend.finishCompute(node);
    profiler.endFrame();
  }
  return { profiler, backend, read, frame };
}

test('one pending batch keeps render and compute totals separate', async () => {
  const f = fixture();
  f.frame();
  f.profiler.beginFrame(101);
  assert.equal(f.profiler.active, false);
  f.read();
  await f.profiler.pending;
  assert.equal(f.profiler.latestSample.totalMs, 2);
  assert.equal(f.profiler.latestComputeSample.totalMs, 3);
  assert.equal(f.profiler.report().compute.total.avgMs, 3);
  f.profiler.dispose();
});

test('a reset while timers are read back publishes nothing of the old generation', async () => {
  const f = fixture();
  f.frame(); f.profiler.reset();
  f.read();
  await f.profiler.pending;
  assert.equal(f.profiler.latestSample, null);
  assert.equal(f.profiler.latestComputeSample, null);
  f.profiler.dispose();
});
