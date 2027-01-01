import assert from 'node:assert/strict';
import test from 'node:test';
import { ComputeTimestampCapture, recordUntrackedCompute } from '../src/editor/performance/qa/ComputeTimestampCapture.js';

const core = ({ expected, measured, complete, passes, totalMs }) => ({ expected, measured, complete, passes, totalMs });

function fixture() {
  let active = true;
  let ms;
  const backend = {
    beginCompute() {}, finishCompute() {}, beginTimer: () => ({}),
    endTimer: async () => (ms === undefined ? null : { delta: ms }),
  };
  const original = { begin: backend.beginCompute, finish: backend.finishCompute };
  let clock = 0;
  const capture = new ComputeTimestampCapture(backend, () => active, () => clock++);
  const submit = (group, time, finish = true) => {
    ms = time;
    backend.beginCompute(group);
    if (finish) backend.finishCompute(group);
  };
  return { backend, original, capture, submit, setActive: value => { active = value; } };
}

test('measures completed groups separately and aggregates repeated names', async () => {
  const f = fixture();
  f.submit({ name: 'snow step' }, 0.4);
  f.submit({ name: 'snow step' }, 0.6);
  const group = Object.assign([{ name: 'fft evolve' }, { name: 'fft stage' }], {});
  f.submit(group, 2);
  assert.deepEqual(core(await f.capture.read(f.capture.snapshot())), {
    expected: 3, measured: 3, complete: true, passes: { 'snow step': 1, 'fft evolve + fft stage': 2 }, totalMs: 3,
  });
});

test('missing, failed and invalid timestamps are not zero cost', async () => {
  const f = fixture();
  f.submit({ name: 'valid' }, 1);
  f.submit({ name: 'missing' });
  f.submit({ name: 'unfinished' }, 4, false);
  f.submit({ name: 'negative' }, -1);
  assert.deepEqual(core(await f.capture.read(f.capture.snapshot())), {
    expected: 4, measured: 1, complete: false, passes: { valid: 1 }, totalMs: null,
  });
});

test('inactive frames are ignored and empty coverage is unknown', async () => {
  const f = fixture();
  f.setActive(false);
  f.submit({ name: 'ignored' }, 2);
  assert.deepEqual(core(await f.capture.read(f.capture.snapshot())), {
    expected: 0, measured: 0, complete: false, passes: {}, totalMs: null,
  });
  f.setActive(true);
  f.submit({}, 0);
  assert.equal((await f.capture.read(f.capture.snapshot())).passes.unnamed, 0);
  f.capture.reset();
  assert.equal(f.capture.snapshot().expected, 0);
});

test('disposal restores hooks without replacing a later owner', () => {
  const f = fixture();
  const later = () => {};
  f.backend.beginCompute = later;
  f.capture.dispose();
  assert.equal(f.backend.beginCompute, later);
  assert.equal(f.backend.finishCompute, f.original.finish);
  assert.equal(ComputeTimestampCapture.supported(f.backend), true);
  assert.equal(ComputeTimestampCapture.supported({}), false);
});

test('direct compute is reported as untracked and family CPU/GPU totals remain distinct', async () => {
  const f = fixture();
  f.submit({ name: 'snow-particles-step' }, 2);
  recordUntrackedCompute(f.backend, 'hi-z-occlusion', 5);
  recordUntrackedCompute(f.backend, 'hi-z-occlusion', 3);
  recordUntrackedCompute({}, 'other-renderer', 9);
  f.setActive(false);
  recordUntrackedCompute(f.backend, 'hi-z-occlusion', 4);
  const sample = await f.capture.read(f.capture.snapshot());
  assert.deepEqual(sample.workloads, { 'snow-particles': { groups: 1, measured: 1, gpuMs: 2, cpuMs: 1 } });
  assert.deepEqual(sample.untracked, { 'hi-z-occlusion': { submissions: 2, passes: 8 } });
  assert.equal(sample.totalMs, 2);
  assert.equal(sample.complete, true, 'complete only for Renderer.compute groups');
  f.capture.reset();
  assert.deepEqual(f.capture.snapshot().untracked, {});
  f.capture.dispose();
  f.setActive(true);
  recordUntrackedCompute(f.backend, 'hi-z-occlusion', 3);
  assert.deepEqual(f.capture.snapshot().untracked, {});
});
