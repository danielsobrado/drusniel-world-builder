import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareWorldExport, worldExportBlob } from '../src/editor/WorldExport.js';

class FakeWorker extends EventTarget {
  postMessage(document) {
    this.snapshot = structuredClone(document);
    queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', {
      data: { blob: worldExportBlob(this.snapshot) },
    })));
  }
  terminate() { this.terminated = true; }
}

test('worker world export preserves exact JSON bytes and captures the requested snapshot', async () => {
  const document = { version: 6, objects: [{ id: 1, x: 10 }], values: [0, null, 'map'] };
  const expected = JSON.stringify(document);
  const worker = new FakeWorker();
  const exporting = prepareWorldExport(document, { workerFactory: () => worker });
  document.objects[0].x = 42;
  const blob = await exporting;
  assert.equal(await blob.text(), expected);
  assert.equal(blob.type, 'application/json');
  assert.equal(worker.terminated, true);
});

test('world export reports worker failures and terminates the worker', async () => {
  const worker = new FakeWorker();
  worker.postMessage = () => { throw new Error('worker transport failed'); };
  await assert.rejects(prepareWorldExport({}, { workerFactory: () => worker }), /worker transport failed/);
  assert.equal(worker.terminated, true);
});
