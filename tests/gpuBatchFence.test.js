import test from 'node:test';
import assert from 'node:assert/strict';
import { GpuBatchFence } from '../src/render/preparation/GpuBatchFence.js';

const settled = () => new Promise((resolve) => { setImmediate(resolve); });
const rendererWith = (queue) => ({ backend: { isWebGPUBackend: true, device: { queue } } });

test('the fence is busy until the GPU has finished its last batch', async () => {
  const finish = [];
  const fence = new GpuBatchFence(rendererWith({ onSubmittedWorkDone: () => new Promise((resolve) => { finish.push(resolve); }) }));
  assert.equal(fence.busy, false);
  fence.submitted();
  fence.submitted();
  finish[0]();
  await settled();
  assert.equal(fence.busy, true, 'the later batch still runs');
  finish[1]();
  await settled();
  assert.equal(fence.busy, false);
});

test('a lost or replaced device, or none, never holds the fence', async () => {
  const lost = new GpuBatchFence(rendererWith({ onSubmittedWorkDone: () => Promise.reject(new Error('lost')) }));
  lost.submitted();
  await settled();
  assert.equal(lost.busy, false);
  const renderer = rendererWith({ onSubmittedWorkDone: () => new Promise(() => {}) });
  const replaced = new GpuBatchFence(renderer);
  replaced.submitted();
  renderer.backend.device = { queue: {} };
  assert.equal(replaced.busy, false);
  const webgl = new GpuBatchFence({ backend: {} });
  webgl.submitted();
  assert.equal(webgl.busy, false);
});
