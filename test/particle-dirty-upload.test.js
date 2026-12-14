import test from 'node:test';
import assert from 'node:assert/strict';
import { createParticleUploadTracker } from '../src/editor/vfx/render/ParticleUploadTracker.js';

function attribute(capacity = 4) {
  return {
    array: new Float32Array(capacity * 4), itemSize: 4, updateRanges: [], version: 0,
    addUpdateRange(start, count) { this.updateRanges.push({ start, count }); },
    clearUpdateRanges() { this.updateRanges.length = 0; },
    set needsUpdate(value) { if (value) this.version++; },
  };
}

test('unchanged packed streams generate no new upload after consumption', () => {
  const a = attribute(), b = attribute();
  const tracker = createParticleUploadTracker([a, b]);
  assert.equal(tracker.publish(4), 128);
  a.clearUpdateRanges(); b.clearUpdateRanges();
  assert.equal(tracker.publish(4), 0);
  assert.equal(a.version, 1);
  a.array[5] = 2;
  assert.equal(tracker.publish(4), 4);
  assert.deepEqual(a.updateRanges, [{ start: 5, count: 1 }]);
  assert.equal(b.version, 1);
});

test('outstanding spans survive multiple updates, invisibility and shrinking', () => {
  const a = attribute(), tracker = createParticleUploadTracker([a]);
  tracker.publish(4); a.clearUpdateRanges();
  a.array[14] = 9;
  tracker.publish(4);
  assert.equal(tracker.publish(0), 0);
  a.array[1] = 3;
  assert.equal(tracker.publish(1), 56);
  assert.deepEqual(a.updateRanges, [{ start: 1, count: 14 }]);
  const version = a.version;
  assert.equal(tracker.publish(1), 56);
  assert.equal(a.version, version);
  a.clearUpdateRanges();
  assert.equal(tracker.publish(4), 0);
});

test('newly exposed slots and changed float bits are tracked exactly', () => {
  const a = attribute(), tracker = createParticleUploadTracker([a]);
  tracker.publish(1); a.clearUpdateRanges();
  assert.equal(tracker.publish(3), 32);
  a.clearUpdateRanges();
  a.array[0] = -0;
  assert.equal(tracker.publish(3), 4);
  assert.deepEqual(a.updateRanges, [{ start: 0, count: 1 }]);
  assert.throws(() => tracker.publish(5), RangeError);
  assert.throws(() => tracker.publish(-1), RangeError);
});
