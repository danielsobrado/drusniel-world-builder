import test from 'node:test';
import assert from 'node:assert/strict';
import { createFrameErrorReporter, runGuardedFrame } from '../src/editor/performance/GuardedFrame.js';

function recoveryLog() {
  const calls = [];
  return {
    calls,
    recovery: {
      render: () => calls.push('render'),
      finish: () => calls.push('finish'),
      report: error => calls.push(`report:${error.message}`),
    },
  };
}

test('a healthy frame runs no recovery and reuses its state', () => {
  const { calls, recovery } = recoveryLog();
  const first = runGuardedFrame((_, state) => { state.worldFrame = state.rendered = state.finished = true; }, 1, recovery);
  const second = runGuardedFrame(() => {}, 2, recovery);
  assert.deepEqual(calls, []);
  assert.ok(first === second);
  assert.equal(second.worldFrame, false);
});

test('an update that throws before the draw still draws and closes the frame', () => {
  const { calls, recovery } = recoveryLog();
  runGuardedFrame((_, state) => { state.worldFrame = true; throw new Error('update'); }, 1, recovery);
  assert.deepEqual(calls, ['report:update', 'render', 'finish']);
});

test('recovery never repeats a step that started, and a non-world frame is not drawn', () => {
  const { calls, recovery } = recoveryLog();
  runGuardedFrame((_, state) => { state.worldFrame = true; state.rendered = true; throw new Error('render'); }, 1, recovery);
  assert.deepEqual(calls, ['report:render', 'finish']);
  calls.length = 0;
  runGuardedFrame(() => { throw new Error('location'); }, 2, recovery);
  assert.deepEqual(calls, ['report:location']);
});

test('a failing recovery step is reported and the next one still runs', () => {
  const { calls, recovery } = recoveryLog();
  recovery.render = () => { throw new Error('draw'); };
  runGuardedFrame((_, state) => { state.worldFrame = true; throw new Error('update'); }, 1, recovery);
  assert.deepEqual(calls, ['report:update', 'report:draw', 'finish']);
});

test('the reporter logs each distinct error once, up to its limit', () => {
  const logged = [];
  const report = createFrameErrorReporter((_, error) => logged.push(error.message), 2);
  const repeated = new Error('same');
  report(repeated);
  report({ stack: `${repeated.stack.split('\n', 2).join('\n')}\n    at anotherCaller (x.js:1:1)` });
  report(new Error('b')); report(new Error('c'));
  assert.deepEqual(logged, ['same', 'b']);
});
