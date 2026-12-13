import assert from 'node:assert/strict';
import test from 'node:test';
import { compileComputePipelines } from '../src/render/preparation/AsyncComputePipelines.js';

function fixture() {
  const calls = [], pipelineData = new Map(), pending = [];
  const renderer = {
    backend: { isWebGPUBackend: true, device: {}, get: pipeline => pipelineData.get(pipeline) },
    _pipelines: new Map(),
    compileComputeAsync(nodes) {
      calls.push(nodes);
      return new Promise((resolve, reject) => pending.push({ resolve, reject, nodes }));
    },
  };
  const finish = ({ error = false } = {}) => {
    const job = pending.shift();
    for (const node of job.nodes) {
      const pipeline = {};
      renderer._pipelines.set(node, { pipeline });
      pipelineData.set(pipeline, { pipeline: {}, error });
    }
    job.resolve();
  };
  return { renderer, calls, pending, finish };
}
const turn = () => new Promise(resolve => setImmediate(resolve));

test('overlapping requests share nodes and serialize remaining compilation', async () => {
  const f = fixture(), a = {}, b = {}, c = {};
  const first = compileComputePipelines(f.renderer, [a, b, a]);
  const second = compileComputePipelines(f.renderer, [b, c]);
  const third = compileComputePipelines(f.renderer, [b]);
  assert.deepEqual(f.calls, [[a, b]]);
  f.finish();
  await first; await third; await turn();
  assert.deepEqual(f.calls, [[a, b], [c]]);
  f.finish(); await second;
});

test('failure waits for every dependent job to settle before caller can dispose', async () => {
  const f = fixture(), a = {}, b = {};
  const first = compileComputePipelines(f.renderer, [a]);
  const second = compileComputePipelines(f.renderer, [a, b]);
  let settled = false;
  const observed = second.catch(error => { settled = true; return error; });
  const failed = assert.rejects(first, /not ready/);
  f.finish({ error: true }); await failed; await turn();
  assert.equal(settled, false);
  assert.deepEqual(f.calls, [[a], [b]]);
  f.finish();
  assert.match((await observed).message, /not ready/);
  const retry = compileComputePipelines(f.renderer, [a]);
  f.finish(); await retry;
});

test('replacement device invalidates active and queued jobs without compiling stale nodes', async () => {
  const f = fixture(), a = {}, b = {};
  const first = compileComputePipelines(f.renderer, [a]);
  const second = compileComputePipelines(f.renderer, [b]);
  const failures = Promise.all([assert.rejects(first, /changed/), assert.rejects(second, /changed/)]);
  f.renderer.backend.device = {};
  f.finish(); await failures;
  assert.deepEqual(f.calls, [[a]]);
  const fresh = compileComputePipelines(f.renderer, [b]);
  f.finish(); await fresh;
});

test('unsupported renderer and rejected compiler are reported; empty list issues no work', async () => {
  const f = fixture();
  await compileComputePipelines(f.renderer, []);
  assert.equal(f.calls.length, 0);
  const first = compileComputePipelines(f.renderer, [{}]);
  f.pending.shift().reject(new Error('compile rejected'));
  await assert.rejects(first, /compile rejected/);
  f.renderer.backend.isWebGPUBackend = false;
  await assert.rejects(compileComputePipelines(f.renderer, [{}]), /not supported/);
});
