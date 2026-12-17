import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { parseQaParams } from '../src/editor/performance/qa/parseQaParams.js';

async function runWorker(path, input) {
  const url = new URL(path, import.meta.url);
  const source = `
    import { parentPort } from 'node:worker_threads';
    globalThis.self = { postMessage: (data, buffers) => parentPort.postMessage(data, buffers) };
    await import(${JSON.stringify(url.href)});
    parentPort.once('message', data => self.onmessage({ data }));
  `;
  const worker = new Worker(new URL('data:text/javascript,' + encodeURIComponent(source)));
  try {
    const reply = once(worker, 'message');
    worker.postMessage(input);
    return (await reply)[0];
  } finally {
    await worker.terminate();
  }
}

test('regional worker transfers typed geometry and horizon worker transfers all mip levels', async () => {
  const result = await runWorker('../src/editor/stylized/hlod/regional.worker.js', {
    clusterId: 'test', origin: { x: 0, z: 0 },
    samples: [{ x: 0, y: 1, z: 0, radius: 32, kind: 'cliff', slope: 0.6, rgb: [0.2,0.2,0.2], snow: 0 }],
  });
  assert.ok(result.mesh.indices instanceof Uint16Array);
  assert.ok(result.mesh.positions.every(Number.isFinite));
  assert.equal(result.mesh.ends[0], result.mesh.indices.length);
  const ring = await runWorker('../src/world-partition/backdropPyramid.worker.js', {
    positions: Float32Array.of(1,1,0, 0,1,1, -1,1,0, 0,1,-1, 100,1,0, 0,1,100, -100,1,0, 0,1,-100),
    spokes: 4, x: 0, z: 0, inner: 1, outer: 100, originX: 10, originZ: 10, size: 8, spacing: 1, margin: 0,
  });
  assert.deepEqual(ring.pyramid.levels.map(l => l.data.length), [64,16,4,1]);
  assert.equal(ring.pyramid.levels.at(-1).data[0], 1);
});

test('QA reports identify the requested HLOD arm', () => {
  assert.equal(parseQaParams('?qa=chunk-cross&hlodOptions=demandHorizon,regional').hlodOptions, 'demandHorizon,regional');
});
