import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldChunkWorkerClient } from '../src/editor/world/WorldChunkWorkerClient.js';
import { WorkerPriorityQueue } from '../src/editor/world/WorkerPriorityQueue.js';

test('a lone queued terrain request is rescored before the next request arrives', () => {
  const client = Object.create(WorldChunkWorkerClient.prototype);
  const job = { id: 1, priority: 99, request: { chunkX: 0, chunkZ: 1 } };
  client.queue = new WorkerPriorityQueue();
  client.queue.push(job);
  client.queuedByKey = new Map([['0:1', job]]);
  let pumps = 0;
  client.pump = () => { pumps++; };
  assert.equal(client.reprioritizeQueuedChunks(() => 0), 1);
  assert.equal(pumps, 1);
  client.queue.push({ id: 2, priority: 2 });
  assert.equal(client.queue.shift(), job);
});
