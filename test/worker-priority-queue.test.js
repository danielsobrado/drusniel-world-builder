import assert from 'node:assert/strict';
import test from 'node:test';
import { WorkerPriorityQueue } from '../src/editor/world/WorkerPriorityQueue.js';

test('heap dispatch stays stable across a large burst, reprioritization and cancellation', () => {
  const queue = new WorkerPriorityQueue();
  const jobs = [];
  for (let id = 1; id <= 4096; id++) {
    const job = { id, priority: (id * 17) % 31 }; jobs.push(job); queue.push(job);
  }
  for (const job of jobs) {
    if (job.id % 7 === 0) queue.remove(job.id);
    else if (job.id % 5 === 0) queue.reprioritize(job, -job.id % 13);
  }
  const expected = jobs.filter(job => job.id % 7 !== 0).sort((a, b) => a.priority - b.priority || a.id - b.id);
  for (const job of expected) assert.equal(queue.shift(), job);
  assert.equal(queue.length, 0); assert.equal(queue.indices.size, 0); assert.equal(queue.shift(), undefined);
});

test('batch scoring preserves stable order, skipped jobs and indexed cancellation', () => {
  const queue = new WorkerPriorityQueue();
  const jobs = Array.from({ length: 4096 }, (_, index) => ({ id: index + 1, priority: index % 17 }));
  for (const job of jobs) queue.push(job);
  assert.equal(queue.reprioritizeAll(jobs, job => job.id % 3 ? -job.id % 13 : undefined), 2731);
  for (const job of jobs) {
    if (job.id % 7 === 0) assert.equal(queue.remove(job.id), true);
  }
  const expected = jobs.filter(job => job.id % 7 !== 0).sort((a, b) => a.priority - b.priority || a.id - b.id);
  for (const job of expected) assert.equal(queue.shift(), job);
  assert.equal(queue.indices.size, 0);
});

test('unchanged batch and single scores skip heap repair', () => {
  const queue = new WorkerPriorityQueue();
  const jobs = [{ id: 1, priority: 1 }, { id: 2, priority: 2 }];
  for (const job of jobs) queue.push(job);
  queue.down = () => { throw new Error('unexpected heap repair'); };
  queue.up = queue.down;
  assert.equal(queue.reprioritizeAll(jobs, job => job.priority), 2);
  assert.equal(queue.reprioritize(jobs[0], 1), true);
});

test('a failed batch scorer leaves the queue ordered', () => {
  const queue = new WorkerPriorityQueue();
  const jobs = [{ id: 1, priority: 1 }, { id: 2, priority: 2 }, { id: 3, priority: 3 }];
  for (const job of jobs) queue.push(job);
  assert.throws(() => queue.reprioritizeAll(jobs, job => {
    if (job.id === 3) throw new Error('score failed');
    return -job.id;
  }), /score failed/);
  assert.deepEqual([queue.shift().id, queue.shift().id, queue.shift().id], [2, 1, 3]);
});
