import assert from 'node:assert/strict';
import test from 'node:test';
import { KeyedStorageOperations } from '../src/editor/KeyedStorageOperations.js';

test('same-key mutations execute in invocation order while other keys progress', async () => {
  const operations = new KeyedStorageOperations();
  const events = [];
  let release;
  const first = operations.run('world', async () => {
    events.push('first started');
    await new Promise(resolve => { release = resolve; });
    events.push('first completed');
  });
  const second = operations.run('world', async () => events.push('second completed'));
  await operations.run('other', async () => events.push('other completed'));
  assert.deepEqual(events, ['first started', 'other completed']);
  release();
  await Promise.all([first, second]);
  assert.deepEqual(events, ['first started', 'other completed', 'first completed', 'second completed']);
  assert.equal(operations.pending.size, 0);
});

test('a failed mutation does not strand subsequent operations', async () => {
  const operations = new KeyedStorageOperations();
  const first = operations.run('world', async () => { throw new Error('write failed'); });
  const failure = assert.rejects(first, /write failed/);
  const second = operations.run('world', async () => 'saved');
  await failure;
  assert.equal(await second, 'saved');
  assert.equal(operations.pending.size, 0);
});
