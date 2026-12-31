import test from 'node:test';
import assert from 'node:assert/strict';
import { IndexedDbDerivedCacheStore } from '../src/cache/IndexedDbDerivedCacheStore.js';
import { LabMeshWriter } from '../src/labs/LabMeshWriter.js';

test('worker cache hits batch recency writes and cannot resurrect evicted entries', async () => {
  const store = new IndexedDbDerivedCacheStore({ indexedDB: null, touchDelayMs: 1 });
  const records = new Map([['a', { key: 'a', hitCount: 5 }], ['b', { key: 'b' }]]);
  let transactions = 0;
  store.transact = async (_, mode, run) => {
    assert.equal(mode, 'readwrite');
    transactions++;
    run({ objectStore: () => ({
      get: key => {
        const request = { result: records.get(key) };
        queueMicrotask(() => request.onsuccess());
        return request;
      },
      put: entry => records.set(entry.key, entry),
    }) });
  };
  for (const key of ['a', 'b', 'a', 'c']) store.queueTouch(key);
  records.delete('b');
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(transactions, 1);
  assert.equal(records.size, 1);
  assert.equal(records.get('a').hitCount, 6);
  store.queueTouch('a');
  store.dispose();
  assert.equal(store.touchTimer, null);
  assert.equal(store.touches.size, 0);
});

test('a writer post failure releases backpressure and copies arrays before transfer', async () => {
  let stopped = false;
  const saved = [];
  const writer = new LabMeshWriter({}, { write: async (_, meshes) => saved.push(meshes) }, {
    createWorker: () => ({
      addEventListener() {},
      postMessage({ type }) { if (type === 'write') throw new Error('lost worker'); },
      terminate() { stopped = true; },
    }),
  });
  const data = Uint8Array.of(42);
  const write = writer.write('a', [{ bytes: 1, data }], 1);
  structuredClone(data, { transfer: [data.buffer] });
  await write;
  assert.equal(stopped, true);
  assert.equal(saved[0][0].data[0], 42);
  await writer.write('b', [{ bytes: 1 }], 1);
  assert.equal(saved.length, 2);
});
