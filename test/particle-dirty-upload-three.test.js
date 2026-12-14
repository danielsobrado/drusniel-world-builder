import test from 'node:test';
import assert from 'node:assert/strict';
import { DynamicDrawUsage, InstancedBufferAttribute, StreamDrawUsage } from 'three';
import Attributes from 'three/src/renderers/common/Attributes.js';
import { AttributeType } from 'three/src/renderers/common/Constants.js';
import { createParticleUploadTracker } from '../src/editor/vfx/render/ParticleUploadTracker.js';

test('version-controlled particle updates avoid r187 unconditional dynamic uploads', () => {
  const calls = [];
  const backend = {
    createAttribute(attribute) { calls.push(['create', attribute.array.length]); },
    updateAttribute(attribute) {
      calls.push(['update', attribute.updateRanges.map(range => ({ ...range }))]);
      attribute.clearUpdateRanges();
    },
    destroyAttribute() {},
  };
  const manager = new Attributes(backend, { createAttribute() {}, destroyAttribute() {} });
  const candidate = new InstancedBufferAttribute(new Float32Array(16), 4).setUsage(StreamDrawUsage);
  const control = new InstancedBufferAttribute(new Float32Array(16), 4).setUsage(DynamicDrawUsage);
  const tracker = createParticleUploadTracker([candidate]);
  try {
    tracker.publish(4);
    manager.update(candidate, AttributeType.VERTEX);
    // Initial creation can leave the pending range intact; the buffer is already initialized.
    tracker.publish(4);
    manager.update(candidate, AttributeType.VERTEX);
    assert.deepEqual(calls, [['create', 16]]);
    candidate.array[5] = 3;
    tracker.publish(4);
    manager.update(candidate, AttributeType.VERTEX);
    assert.equal(calls.length, 2);
    tracker.publish(4);
    manager.update(candidate, AttributeType.VERTEX);
    assert.equal(calls.length, 2);
    candidate.array[9] = 7;
    tracker.publish(4);
    manager.update(candidate, AttributeType.VERTEX);
    assert.deepEqual(calls.at(-1), ['update', [{ start: 9, count: 1 }]]);
    manager.update(control, AttributeType.VERTEX);
    manager.update(control, AttributeType.VERTEX);
    assert.deepEqual(calls.at(-1), ['update', []]);
  } finally {
    manager.dispose();
  }
});
