import assert from 'node:assert/strict';
import test from 'node:test';
import { isOnMap, nearestRecord } from '../src/editor/map/worldMapRecords.js';

test('a record is on the map when it has a place and was not removed', () => {
  assert.equal(isOnMap({ x: 1, y: '2' }), true);
  assert.equal(isOnMap({ x: 1 }), false);
  assert.equal(isOnMap({ x: 1, y: 2, removed: true }), false);
  assert.equal(isOnMap(null), false);
});

test('the nearest record within reach is found, passing over removed ones', () => {
  const removed = { x: 0, y: 0, removed: true };
  const near = { x: 3, y: 0 };
  const far = { x: 5, y: 0 };
  const fromOrigin = ({ x, y }) => Math.hypot(x, y);
  assert.equal(nearestRecord([far, removed, near], 10, fromOrigin), near);
  assert.equal(nearestRecord([far, removed, near], 2, fromOrigin), null);
  assert.equal(nearestRecord(undefined, 10, fromOrigin), null);
});
