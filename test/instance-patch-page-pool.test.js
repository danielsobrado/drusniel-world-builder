import assert from 'node:assert/strict';
import test from 'node:test';
import { InstancePatchPagePool } from '../src/editor/stylized/lod/InstancePatchPagePool.js';

test('patch page pooling reuses completed storage without aliasing live publications', () => {
  const pool = new InstancePatchPagePool(2048);
  const a = pool.acquire(3);
  const b = pool.acquire(3);
  assert.notEqual(a.values, b.values);
  a.count = 7;
  pool.release(3, a);
  assert.equal(pool.retainedBytes, 1024);
  const c = pool.acquire(3);
  assert.equal(c, a);
  assert.equal(c.count, 0);
  assert.equal(pool.retainedBytes, 0);
  assert.notEqual(c.values, b.values);
});

test('patch page retention is bounded and separated by attribute stride', () => {
  const pool = new InstancePatchPagePool(1024);
  const a = pool.acquire(3);
  const b = pool.acquire(3);
  pool.release(3, a);
  pool.release(3, b);
  assert.equal(pool.retainedBytes, 1024);
  assert.notEqual(pool.acquire(1), a);
  assert.equal(pool.acquire(3), a);
  assert.equal(pool.retainedBytes, 0);
});
