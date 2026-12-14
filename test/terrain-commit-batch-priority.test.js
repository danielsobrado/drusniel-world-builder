import test from 'node:test';
import assert from 'node:assert/strict';
import { TerrainCommitQueue } from '../src/editor/world/TerrainCommitQueue.js';

function enqueue(queue, id, priority, token = 1) {
  queue.enqueue({ slot: { slotIndex: id }, page: {}, token, priority, enqueuedAt: 0 });
}

test('terrain batch rescoring preserves stable order and indexed slot replacement', () => {
  const queue = new TerrainCommitQueue({ now: () => 0 });
  const count = 4096;
  for (let id = 0; id < count; id++) enqueue(queue, id, id % 17);
  let rebuilds = 0;
  const rebuild = queue.heap.rebuild.bind(queue.heap);
  queue.heap.rebuild = () => { rebuilds++; rebuild(); };
  const score = id => -(id % 13);
  const expectedChanges = Array.from({ length: count }, (_, id) => id).filter(id => id % 17 !== score(id)).length;
  assert.equal(queue.reprioritize(job => score(job.slot.slotIndex)), expectedChanges);
  assert.equal(rebuilds, 1);
  enqueue(queue, 123, -30, 2);
  assert.equal(queue.reprioritize(job => job.priority), 0);
  assert.equal(rebuilds, 1);
  const actual = [];
  queue.drain(job => actual.push([job.slot.slotIndex, job.token]));
  const expected = [[123, 2], ...Array.from({ length: count }, (_, id) => id)
    .filter(id => id !== 123).sort((a, b) => score(a) - score(b) || a - b).map(id => [id, 1])];
  assert.deepEqual(actual, expected);
  assert.equal(queue.heap.indices.size, 0);
  assert.equal(queue.entriesBySlot.size, 0);
});

test('one changed terrain priority uses indexed repair and no full rebuild', () => {
  const queue = new TerrainCommitQueue({ now: () => 0 });
  enqueue(queue, 0, 0);
  enqueue(queue, 1, 1);
  queue.heap.rebuild = () => { throw Error('unexpected rebuild'); };
  assert.equal(queue.reprioritize(job => job.slot.slotIndex === 1 ? -1 : job.priority), 1);
  const ids = [];
  queue.drain(job => ids.push(job.slot.slotIndex));
  assert.deepEqual(ids, [1, 0]);
});

test('terrain heap remains valid if a batch scorer throws after changes', () => {
  const queue = new TerrainCommitQueue({ now: () => 0 });
  for (let id = 0; id < 4; id++) enqueue(queue, id, id);
  assert.throws(() => queue.reprioritize(job => {
    if (job.slot.slotIndex === 2) throw Error('score failed');
    return -job.slot.slotIndex - 1;
  }), /score failed/);
  const ids = [];
  queue.drain(job => ids.push(job.slot.slotIndex));
  assert.deepEqual(ids, [1, 0, 2, 3]);
});
