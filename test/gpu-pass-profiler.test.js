import assert from 'node:assert/strict';
import test from 'node:test';
import { GpuPassProfiler } from '../src/editor/performance/qa/GpuPassProfiler.js';

test('normal rendering and unsupported adapters never request GPU readback', () => {
  const renderer = { backend: { isWebGPUBackend: true, hasTimestamp: true,
    beginTimer() { throw new Error('Normal-runtime readback'); } } };
  const normal = new GpuPassProfiler(renderer);
  normal.beginFrame(0); normal.endFrame(); assert.equal(normal.report(), null);
  const unsupported = new GpuPassProfiler({ backend: { isWebGPUBackend: true, hasTimestamp: false } }, { requested: true });
  unsupported.beginFrame(0); unsupported.endFrame(); assert.equal(unsupported.report().supported, false);
});

test('GPU pass readback is asynchronous, attributed by context and excluded after a capture reset', async () => {
  let release, timers = 0;
  const backend = { isWebGPUBackend: true, hasTimestamp: true, beginRender() {}, beginTimer() { timers++; return {}; },
    endTimer: () => new Promise(resolve => { release = () => resolve({ delta: 2.5 }); }) };
  const renderer = { backend };
  const profiler = new GpuPassProfiler(renderer, { requested: true, sampleEvery: 1 }); profiler.reset();
  profiler.beginFrame(16); backend.beginRender({ id: 4, color: false }); profiler.endFrame();
  profiler.beginFrame(32); backend.beginRender({ id: 4, color: false }); assert.equal(timers, 1, 'nothing is timed while a readback is pending');
  release(); await profiler.pending;
  assert.equal(profiler.report().total.avgMs, 2.5);
  assert.equal(profiler.report().passes['shadow/depth (context 4)'].avgMs, 2.5);
  profiler.beginFrame(48); backend.beginRender({ id: 5, color: true }); profiler.endFrame();
  profiler.reset(); release(); await profiler.pending;
  assert.equal(profiler.report().total.samples, 0); profiler.dispose();
});

test('a burst times consecutive frames and reads them back together', async () => {
  let frame = 0, timers = 0, release;
  const readback = new Promise(resolve => { release = resolve; });
  const backend = { isWebGPUBackend: true, hasTimestamp: true, beginRender() {}, beginTimer() { timers++; return {}; },
    endTimer() { const delta = frame; return readback.then(() => ({ delta })); } };
  const renderer = { backend };
  const profiler = new GpuPassProfiler(renderer, { requested: true, sampleEvery: 8, burstFrames: 3 });
  const draw = () => { frame++; profiler.beginFrame(frame * 16); backend.beginRender({ id: 1, color: true }); profiler.endFrame(); };
  draw(); draw(); assert.equal(profiler.pending, null);
  draw(); assert.ok(profiler.pending);
  draw(); assert.equal(timers, 3, 'nothing is timed while a readback is pending');
  release(); await profiler.pending;
  assert.deepEqual(profiler.report().frames.map(sample => [sample.timestamp, sample.totalMs]), [[16, 1], [32, 2], [48, 3]]);
  profiler.reset(); draw(); profiler.reset(); draw(); draw();
  assert.equal(profiler.pending, null, 'a reset drops a half-filled burst');
  profiler.dispose();
});
