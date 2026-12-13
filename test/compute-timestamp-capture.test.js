import assert from 'node:assert/strict';
import test from 'node:test';
import { ComputeTimestampCapture } from '../src/editor/performance/qa/ComputeTimestampCapture.js';

function fixture() {
  let active = true;
  const times = new Map();
  const backend = {
    beginCompute() {}, finishCompute() {}, getTimestampUID: group => group.uid,
    hasTimestampQuery: uid => times.has(uid), getTimestamp: uid => times.get(uid),
  };
  const original = { begin: backend.beginCompute, finish: backend.finishCompute };
  const capture = new ComputeTimestampCapture(backend, () => active);
  const submit = (group, ms, finish = true) => {
    backend.beginCompute(group);
    if (finish) backend.finishCompute(group);
    if (ms !== undefined) times.set(group.uid, ms);
  };
  return { backend, original, capture, submit, setActive: value => { active = value; } };
}

test('measures completed groups separately and aggregates repeated names', () => {
  const f = fixture();
  f.submit({ uid: 'c:1', name: 'snow step' }, 0.4);
  f.submit({ uid: 'c:2', name: 'snow step' }, 0.6);
  const group = Object.assign([{ name: 'fft evolve' }, { name: 'fft stage' }], { uid: 'c:3' });
  f.submit(group, 2);
  assert.deepEqual(f.capture.read(f.capture.snapshot()), {
    expected: 3, measured: 3, complete: true, passes: { 'snow step': 1, 'fft evolve + fft stage': 2 }, totalMs: 3,
  });
});

test('missing, failed, duplicate and invalid timestamps are not zero cost', () => {
  const f = fixture();
  f.submit({ uid: 'c:1', name: 'valid' }, 1);
  f.submit({ uid: 'c:2', name: 'missing' });
  f.submit({ uid: 'c:3', name: 'unfinished' }, 4, false);
  f.submit({ uid: 'c:4', name: 'negative' }, -1);
  f.submit({ uid: 'c:1', name: 'duplicate' }, 1);
  f.submit({ uid: 'r:1', name: 'wrong pool' }, 3);
  assert.deepEqual(f.capture.read(f.capture.snapshot()), {
    expected: 6, measured: 1, complete: false, passes: { valid: 1 }, totalMs: null,
  });
});

test('inactive frames are ignored and empty coverage is unknown', () => {
  const f = fixture();
  f.setActive(false);
  f.submit({ uid: 'c:1', name: 'ignored' }, 2);
  assert.deepEqual(f.capture.read(f.capture.snapshot()), {
    expected: 0, measured: 0, complete: false, passes: {}, totalMs: null,
  });
  f.setActive(true);
  f.submit({ uid: 'c:2' }, 0);
  assert.equal(f.capture.read(f.capture.snapshot()).passes.unnamed, 0);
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
