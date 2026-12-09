import test from 'node:test';
import assert from 'node:assert/strict';
import { ROOM_OCCLUSION, roomOcclusion } from '../src/editor/world/settlements/view/interior/RoomOcclusion.js';

const room = { x0: 0, x1: 4, back: 0, inner: 4 };
const table = { solid: [1, 2, 1, 2, 0.8] };
const UP = [0, 1, 0];

test('a room is darker where its surfaces meet and under its furniture', () => {
  const occlusion = roomOcclusion(room, 1, 3.7, [table, { type: 'rug' }]);
  const open = occlusion([3, 1, 3], UP);
  assert.ok(open > 0.9, `open floor ${open}`);
  assert.ok(occlusion([0.02, 1, 3], UP) < open * 0.7, 'floor against the wall');
  assert.ok(occlusion([1.5, 1, 1.5], UP) < open * 0.5, 'floor under the table');
  assert.ok(occlusion([1.5, 1, 2.3], UP) < open, 'floor beside the table');
  // A wall is dark at its foot, not at head height.
  const wall = [1, 0, 0];
  assert.ok(occlusion([0, 1.02, 3], wall) < occlusion([0, 2.3, 3], wall) * 0.7);
  // The table's own top and sides face away from it and keep their light.
  assert.ok(occlusion([1.5, 1.8, 1.5], UP) > 0.9);
  assert.ok(occlusion([2, 1.75, 1.5], [1, 0, 0]) > 0.9);
  // Never black.
  assert.ok(occlusion([0.01, 1, 0.01], UP) >= ROOM_OCCLUSION.floor);
});
