import test from 'node:test';
import assert from 'node:assert/strict';
import { roomShadow } from '../src/editor/world/settlements/view/interior/RoomShadow.js';

const UP = [0, 1, 0];

test('furniture keeps a light off what stands behind or under it', () => {
  const shadow = roomShadow(1, [{ solid: [1, 2, 1, 2, 0.8] }, { solid: [0, 0.36, 0, 4, 1.7] }, { type: 'rug' }]);
  const candle = [1.5, 2.1, 1.5];
  assert.equal(shadow([1.5, 1, 1.5], UP, candle), true, 'floor under the table');
  assert.equal(shadow([3.5, 1, 3.5], UP, candle), false, 'open floor the candle sees');
  assert.equal(shadow([1.5, 1.8, 1.5], UP, candle), false, 'the table top under its own candle');
  const hearth = [1.5, 1.7, 0.2];
  assert.equal(shadow([1.5, 1, 2.6], UP, hearth), true, 'floor behind the table from the fire');
  // A window above the shelves: the shelves hold the light and do not block it.
  assert.equal(shadow([2, 1, 2.5], UP, [0.1, 2.6, 2]), false);
  assert.equal(shadow([2, 1, 2.5], UP, [0.1, 1.6, 2]), false);
  // Books inside the shelves' box still see the room.
  assert.equal(shadow([0.3, 2, 2], [1, 0, 0], [3, 2.2, 2]), false);
  assert.equal(roomShadow(1, [{ type: 'rug' }]), null);
});
