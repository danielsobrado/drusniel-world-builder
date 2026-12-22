import assert from 'node:assert/strict';
import test from 'node:test';
import { SettleProgress, settleBlockers, settleProgressDigest } from '../src/editor/performance/qa/SettleProgress.js';
import { WorldVisualQa } from '../src/editor/performance/qa/WorldVisualQa.js';

const scene = (tree = {}, rest = {}) => ({ terrain: { resident: 49, loading: 0, pendingCommits: 0 },
  scenery: { ready: false, blockers: ['tree'], queues: { tree: { depth: 1, oldestAgeMs: 0, advanced: 0, blocked: 0, cancelled: 0, ...tree } } },
  collision: true, construction: true, reflections: { ready: true }, ...rest });

test('ages, dependency retries and cancellations are not progress; finished work is', () => {
  const before = settleProgressDigest(scene());
  assert.equal(settleProgressDigest(scene({ oldestAgeMs: 900, blocked: 40, cancelled: 3 })), before);
  assert.notEqual(settleProgressDigest(scene({ advanced: 1 })), before);
  assert.notEqual(settleProgressDigest(scene(), 1), before, 'a prepared draw counts');
});

test('a settle stalls only after nothing has changed for the whole limit', () => {
  const progress = new SettleProgress({ stallMs: 5000, sampleMs: 1000 });
  let digest = 'a';
  for (let now = 0; now <= 4000; now += 500) assert.equal(progress.update(now, () => digest), false);
  digest = 'b';
  assert.equal(progress.update(5000, () => digest), false, 'progress restarts the clock');
  assert.equal(progress.update(9000, () => digest), false);
  assert.equal(progress.update(10000, () => digest), true);
});

test('a stuck pose fails early and names what it waits on', async () => {
  const previous = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = resolve => setTimeout(resolve, 5);
  try {
    const qa = Object.create(WorldVisualQa.prototype);
    Object.assign(qa, { editor: {}, disposed: false, readiness: () => ({ ready: false, ...scene({}, { collision: false }) }) });
    const started = performance.now();
    await assert.rejects(qa.settle({ timeoutMs: 60000, stallMs: 1000 }), /no progress for 1 s; waiting on scenery:tree, collision/);
    assert.ok(performance.now() - started < 10000);
  } finally { globalThis.requestAnimationFrame = previous; }
  assert.deepEqual(settleBlockers(scene({}, { scenery: { ready: true } })), []);
});
