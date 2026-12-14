import test from 'node:test';
import assert from 'node:assert/strict';
import { StreamingPublicationScheduler, StreamingTaskResult } from '../src/editor/performance/StreamingPublicationScheduler.js';

const budget = { shouldYield: () => false, run: work => work(), canPublish: () => true };
const done = () => StreamingTaskResult.DONE;

test('a failed replacement cancellation cannot prevent the new publication', () => {
  const errors = [];
  const scheduler = new StreamingPublicationScheduler({ clock: () => 0, logger: { error: (...args) => errors.push(args) } });
  let runs = 0;
  scheduler.enqueue({ key: 'terrain', runSlice: done, cancel() { throw Error('retire failed'); } });
  scheduler.enqueue({ key: 'terrain', runSlice() { runs++; return done(); } });
  assert.equal(errors.length, 1);
  scheduler.runFrame({ budget });
  assert.equal(runs, 1);
  assert.equal(scheduler.tasks.size, 0);
});

test('same-key reentrant enqueue retains the latest replacement and retires displaced tasks once', () => {
  const scheduler = new StreamingPublicationScheduler({ clock: () => 0 });
  const cancelled = [], runs = [];
  scheduler.enqueue({ key: 'terrain', runSlice: done, cancel() {
    cancelled.push('old');
    scheduler.enqueue({ key: 'terrain', runSlice() { runs.push('latest'); return done(); } });
  } });
  scheduler.enqueue({ key: 'terrain', runSlice() { runs.push('middle'); return done(); }, cancel() { cancelled.push('middle'); } });
  scheduler.runFrame({ budget });
  assert.deepEqual(cancelled, ['old', 'middle']);
  assert.deepEqual(runs, ['latest']);
});

test('generation invalidation retires all old tasks despite errors and preserves new generation work', () => {
  const errors = [], cancelled = [], runs = [];
  let now = 100;
  const scheduler = new StreamingPublicationScheduler({ clock: () => now, logger: { error: (...args) => errors.push(args) } });
  scheduler.enqueue({ key: 'first', runSlice: done, cancel() {
    cancelled.push('first');
    scheduler.enqueue({ key: 'second', runSlice() { runs.push('new'); return done(); } });
    throw Error('retire failed');
  } });
  scheduler.enqueue({ key: 'second', runSlice: done, cancel() { cancelled.push('second'); } });
  now = 5000;
  scheduler.invalidateGeneration();
  assert.deepEqual(cancelled, ['first', 'second']);
  assert.equal(errors.length, 1);
  assert.equal(scheduler.tasks.get('second').waitingSince, 5000);
  scheduler.runFrame({ budget });
  assert.deepEqual(runs, ['new']);
});

test('generation invalidation during a running slice never executes the obsolete ranked task', () => {
  const scheduler = new StreamingPublicationScheduler({ clock: () => 0 });
  const events = [];
  scheduler.enqueue({ key: 'cut', priority: 0, runSlice() {
    scheduler.invalidateGeneration();
    scheduler.enqueue({ key: 'next', runSlice() { events.push('next'); return done(); } });
    return done();
  } });
  scheduler.enqueue({ key: 'stale', priority: 1, runSlice() { events.push('stale'); return done(); }, cancel() { events.push('cancel'); } });
  scheduler.runFrame({ budget });
  assert.deepEqual(events, ['cancel']);
  scheduler.runFrame({ budget });
  assert.deepEqual(events, ['cancel', 'next']);
});
