import test from 'node:test';
import assert from 'node:assert/strict';
import { createSettlementBakeQueue } from '../src/editor/world/settlements/surfaces/SettlementBakeQueue.js';

test('queued stale surface jobs never start and valid work continues', async () => {
  const queue = createSettlementBakeQueue();
  const events = [];
  let release, current = true;
  const gate = new Promise(resolve => { release = resolve; });
  const a = queue.enqueue(async checkpoint => { events.push('a'); await gate; checkpoint(); });
  const b = queue.enqueue(() => events.push('b'), () => current);
  const c = queue.enqueue(() => events.push('c'));
  const rejected = assert.rejects(b, error => error.cancelled === true);
  await Promise.resolve();
  current = false; release();
  await a; await rejected; await c;
  assert.deepEqual(events, ['a', 'c']);
});

test('closing a running queue permits compile settlement but prevents subsequent GPU work', async () => {
  const queue = createSettlementBakeQueue();
  const events = [];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const a = queue.enqueue(async checkpoint => {
    try { events.push('compile'); await gate; checkpoint(); events.push('draw'); }
    finally { events.push('cleanup'); }
  });
  const b = queue.enqueue(() => events.push('queued'));
  const ra = assert.rejects(a, error => error.cancelled === true);
  const rb = assert.rejects(b, error => error.cancelled === true);
  await Promise.resolve();
  queue.close();
  assert.deepEqual(events, ['compile']);
  release();
  await ra; await rb;
  await assert.rejects(queue.enqueue(() => events.push('late')), error => error.cancelled === true);
  assert.deepEqual(events, ['compile', 'cleanup']);
});
