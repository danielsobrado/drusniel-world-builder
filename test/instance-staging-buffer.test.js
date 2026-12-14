import test from 'node:test';
import assert from 'node:assert/strict';
import { InstanceStagingBuffer } from '../src/editor/stylized/lod/InstanceStagingBuffer.js';

function device(maxBufferSize = 1024) {
  const allocations = [];
  return { limits: { maxBufferSize }, queue: {}, allocations,
    createBuffer({ size, usage }) {
      const buffer = { size, usage, destroyed: 0, destroy() { this.destroyed++; } };
      allocations.push(buffer);
      return buffer;
    } };
}

test('scratch allocation is reused and grows within the configured cap', () => {
  const gpu = device(), pool = new InstanceStagingBuffer(256);
  const first = pool.acquire(gpu, 64);
  assert.equal(pool.acquire(gpu, 32), first);
  const larger = pool.acquire(gpu, 96);
  assert.equal(larger.size, 128);
  assert.equal(first.destroyed, 1);
  const capped = pool.acquire(gpu, 252);
  assert.equal(capped.size, 256);
  assert.equal(larger.destroyed, 1);
  assert.equal(pool.acquire(gpu, 256), capped);
  pool.clear();
  pool.clear();
  assert.equal(capped.destroyed, 1);
});

test('device and queue replacement never reuse the previous allocation', () => {
  const a = device(), b = device(), pool = new InstanceStagingBuffer(256);
  const first = pool.acquire(a, 64);
  a.queue = {};
  const second = pool.acquire(a, 64);
  assert.notEqual(first, second);
  assert.equal(first.destroyed, 1);
  assert.notEqual(pool.acquire(b, 64), second);
  assert.equal(second.destroyed, 1);
  pool.clear();
});

test('invalid sizes and device limits reject allocation before disturbing resident scratch', () => {
  const gpu = device(128), pool = new InstanceStagingBuffer(256);
  const first = pool.acquire(gpu, 64);
  for (const bytes of [0, -4, 3, 132, Infinity]) assert.throws(() => pool.acquire(gpu, bytes), RangeError);
  assert.equal(pool.buffer, first);
  assert.equal(gpu.allocations.length, 1);
  pool.clear();
});
