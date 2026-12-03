import assert from 'node:assert/strict';
import test from 'node:test';

import { ConstructionBuildQueue } from '../src/editor/construction/render/ConstructionBuildQueue.js';

function job(id, priority) {
  return { constructionId: 'wall', module: { id }, requestedBand: 'near', priority };
}

test('construction build queue prioritizes visible work and keeps one current job per module', () => {
  const queue = new ConstructionBuildQueue();
  queue.upsert(job('far', 100));
  queue.upsert(job('near', 1));
  queue.upsert({ ...job('far', 5), requestedBand: 'coarse' });

  assert.equal(queue.length, 2);
  assert.equal(queue.shift().module.id, 'near');
  const replaced = queue.shift();
  assert.equal(replaced.module.id, 'far');
  assert.equal(replaced.requestedBand, 'coarse');
  assert.equal(queue.length, 0);
});

test('construction build queue updates priority without a linear selection scan', () => {
  const queue = new ConstructionBuildQueue();
  queue.upsert(job('first', 10));
  queue.upsert(job('second', 5));
  queue.upsert(job('first', 1));

  assert.equal(queue.length, 2);
  assert.equal(queue.shift().module.id, 'first');
  assert.equal(queue.shift().module.id, 'second');
});

test('construction build queue keeps FIFO order for equal priorities', () => {
  const queue = new ConstructionBuildQueue();
  queue.upsert(job('first', 1));
  queue.upsert(job('second', 1));

  assert.equal(queue.shift().module.id, 'first');
  assert.equal(queue.shift().module.id, 'second');
});

test('requeued modules cannot inherit the priority of removed heap entries', () => {
  const queue = new ConstructionBuildQueue();
  queue.upsert(job('reused', 1));
  queue.removeModule('wall', 'reused');
  queue.upsert(job('reused', 100));
  queue.upsert(job('visible', 5));
  assert.equal(queue.shift().module.id, 'visible');
  assert.equal(queue.shift().module.id, 'reused');
  assert.equal(queue.length, 0);
});

test('removing a construction invalidates its prior queue entries', () => {
  const queue = new ConstructionBuildQueue();
  queue.upsert(job('old', 1));
  queue.removeConstruction('wall');
  queue.upsert(job('old', 5));
  queue.upsert({ ...job('other', 2), constructionId: 'bridge' });
  assert.equal(queue.shift().module.id, 'other');
  assert.equal(queue.shift().module.id, 'old');
});
