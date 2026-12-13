import assert from 'node:assert/strict';
import test from 'node:test';
import { ComputePreparation } from '../src/render/preparation/ComputePreparation.js';

function fixture() {
  let resolve, reject;
  const gate = new Promise((yes, no) => { resolve = yes; reject = no; });
  const renderer = { backend: { device: {} } };
  const events = [];
  const preparation = new ComputePreparation({ renderer, nodes: ['init', 'step'],
    retain: () => { events.push('retain'); return () => events.push('release'); },
    compile: async (_, nodes) => { events.push(...nodes); await gate; },
    onError: error => events.push(error.message),
  });
  return { preparation, renderer, events, resolve, reject };
}

test('coalesces requests, compiles without dispatch, and releases on success', async () => {
  const f = fixture();
  const pending = f.preparation.prepare();
  assert.equal(f.preparation.prepare(), pending);
  assert.equal(f.preparation.ready(), false);
  await Promise.resolve();
  assert.deepEqual(f.events, ['retain', 'init', 'step']);
  f.resolve();
  assert.equal(await pending, true);
  assert.equal(f.preparation.ready(), true);
  assert.deepEqual(f.events, ['retain', 'init', 'step', 'release']);
  f.preparation.dispose(() => f.events.push('retire'));
  assert.equal(f.events.at(-1), 'retire');
});

test('disposal during compilation retires nodes before releasing dependencies', async () => {
  const f = fixture();
  const pending = f.preparation.prepare();
  await Promise.resolve();
  assert.equal(f.preparation.dispose(() => f.events.push('retire')), pending);
  f.preparation.dispose(() => f.events.push('duplicate'));
  assert.deepEqual(f.events, ['retain', 'init', 'step']);
  f.resolve();
  assert.equal(await pending, false);
  assert.deepEqual(f.events, ['retain', 'init', 'step', 'retire', 'release']);
  assert.equal(f.preparation.ready(), false);
});

test('disposal before queued work begins cancels it without retaining resources', async () => {
  const f = fixture();
  const pending = f.preparation.prepare();
  f.preparation.dispose(() => f.events.push('retire'));
  assert.equal(await pending, false);
  assert.deepEqual(f.events, ['retire']);
});

test('compile rejection hides the candidate and releases the dependency', async () => {
  const f = fixture();
  const pending = f.preparation.prepare();
  await Promise.resolve();
  f.reject(new Error('compile failed'));
  assert.equal(await pending, false);
  assert.equal(f.preparation.state, 'failed');
  assert.deepEqual(f.events, ['retain', 'init', 'step', 'compile failed', 'release']);
  assert.equal(await f.preparation.prepare(), false);
});

test('device replacement invalidates pending and already prepared nodes', async () => {
  for (const during of [true, false]) {
    const f = fixture();
    const pending = f.preparation.prepare();
    await Promise.resolve();
    if (during) f.renderer.backend.device = {};
    f.resolve();
    assert.equal(await pending, !during);
    if (!during) f.renderer.backend.device = {};
    assert.equal(f.preparation.ready(), false);
    assert.equal(f.preparation.state, 'failed');
    assert.equal(f.events.at(-1), 'release');
  }
});
