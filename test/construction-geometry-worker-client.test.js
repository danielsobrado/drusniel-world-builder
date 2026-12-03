import assert from 'node:assert/strict';
import test from 'node:test';
import { ConstructionGeometryWorkerClient } from '../src/editor/construction/compile/ConstructionGeometryWorkerClient.js';

function fixture() {
  const listeners = new Map(), messages = [];
  const worker = {
    addEventListener(type, handler) { listeners.set(type, handler); },
    postMessage(message) { messages.push(message); },
    terminate() {},
  };
  const client = new ConstructionGeometryWorkerClient({ workerFactory: () => worker });
  const request = () => ({ groundPatch: { values: new Float32Array(4) } });
  return { client, listeners, messages, request };
}

test('geometry submissions are bounded and invalid products reject instead of stalling', async () => {
  const { client, listeners, messages, request } = fixture();
  try {
    const first = client.request(request()), second = client.request(request());
    assert.equal(client.available, false);
    await assert.rejects(client.request(request()), /at capacity/);
    assert.equal(messages.length, 2);
    const invalid = assert.rejects(first, /invalid product/);
    listeners.get('message')({ data: { id: 1 } });
    await invalid;
    assert.equal(client.available, true);
    const product = { meshes: [], stats: {} };
    listeners.get('message')({ data: { id: 2, product, durationMs: 1 } });
    assert.equal(await second, product);
    assert.equal(client.pending.size, 0);
  } finally { client.dispose(); }
});

test('malformed transport rejects all pending jobs and retires the worker', async () => {
  const { client, listeners, request } = fixture();
  try {
    const pending = assert.rejects(client.request(request()), /invalid response/);
    listeners.get('message')({ data: null });
    await pending;
    assert.equal(client.available, false);
    assert.equal(client.pending.size, 0);
  } finally { client.dispose(); }
});
