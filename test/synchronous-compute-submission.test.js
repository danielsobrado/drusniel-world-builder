import assert from 'node:assert/strict';
import test from 'node:test';
import { canSubmitSynchronousCompute, submitSynchronousCompute } from '../src/render/preparation/SynchronousComputeSubmission.js';

test('only ready renderers submit synchronous work', () => {
  assert.equal(canSubmitSynchronousCompute(null), false);
  assert.equal(canSubmitSynchronousCompute({ compute() {}, hasInitialized: () => false }), false);
  assert.equal(canSubmitSynchronousCompute({ compute() {}, _isDeviceLost: true }), false);
  let calls = 0;
  const renderer = { compute() { calls++; }, hasInitialized: () => true };
  submitSynchronousCompute(renderer, {});
  assert.equal(calls, 1);
});

test('device or backend replacement during submission is rejected', () => {
  for (const replaceBackend of [false, true]) {
    const renderer = { backend: { device: {} }, compute() {
      if (replaceBackend) this.backend = { device: {} };
      else this.backend.device = {};
    } };
    assert.throws(() => submitSynchronousCompute(renderer, {}), /changed/);
  }
});
