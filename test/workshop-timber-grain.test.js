import test from 'node:test';
import assert from 'node:assert/strict';
import { beveledBox, quarterTurnUv } from '../src/editor/workshop/ProceduralWorkshopGeometry.js';
import { HouseKit } from '../src/editor/workshop/village/HouseKit.js';

const spread = (geometry, axis) => {
  const { array } = geometry.getAttribute('uv');
  const values = Array.from({ length: array.length / 2 }, (_, index) => array[index * 2 + axis]);
  return Math.max(...values) - Math.min(...values);
};
const inHouse = (slot, geometry) => new HouseKit({ seed: 1 }, { wood: [], stone: [] }).add(slot, geometry);

test('the grain of house timber runs along beams and up posts', () => {
  const beam = inHouse('wood', beveledBox({ width: 4, height: 0.2, depth: 0.2 }));
  const post = inHouse('wood', quarterTurnUv(beveledBox({ width: 0.2, height: 4, depth: 0.2 })));
  for (const [name, member] of Object.entries({ beam, post })) {
    assert.ok(spread(member, 1) > 5 * spread(member, 0), `${name} is grained across its length`);
  }
});

test('only wood is turned', () => {
  const block = inHouse('stone', beveledBox({ width: 4, height: 0.2, depth: 0.2 }));
  assert.ok(spread(block, 0) > 5 * spread(block, 1));
});
