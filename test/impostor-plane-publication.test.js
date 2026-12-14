import test from 'node:test';
import assert from 'node:assert/strict';
import { publishImpostorPlanes } from '../src/editor/stylized/impostor/ImpostorPlanePublication.js';

function attribute() {
  return { array: new Float32Array(24), itemSize: 4, updateRanges: [], version: 0,
    clearUpdateRanges() { this.updateRanges.length = 0; },
    addUpdateRange(start, count) { this.updateRanges.push({ start, count }); },
    set needsUpdate(value) { if (value) this.version++; } };
}

test('unchanged frustum leaves pending upload ranges and version untouched', () => {
  const target = attribute();
  const planes = Float32Array.from({ length: 24 }, (_, i) => i * 0.125);
  assert.equal(publishImpostorPlanes(target, planes), 96);
  assert.equal(target.version, 1);
  assert.equal(publishImpostorPlanes(target, planes), 0);
  assert.deepEqual(target.updateRanges, [{ start: 0, count: 24 }]);
  assert.equal(target.version, 1);
  target.clearUpdateRanges();
  assert.equal(publishImpostorPlanes(target, planes), 0);
  assert.equal(target.updateRanges.length, 0);
});

test('changed planes and explicit surface recovery retain full upload', () => {
  const target = attribute(), planes = new Float32Array(24);
  planes[23] = -3.125;
  assert.equal(publishImpostorPlanes(target, planes), 96);
  assert.deepEqual(target.array, planes);
  planes[3] = 2.5;
  assert.equal(publishImpostorPlanes(target, planes), 96);
  assert.equal(target.array[3], 2.5);
  assert.equal(publishImpostorPlanes(target, planes, true), 96);
  assert.equal(target.version, 3);
});
