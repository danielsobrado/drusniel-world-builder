import test from 'node:test';
import assert from 'node:assert/strict';
import { PLANK_FLOOR, plankFloor } from '../src/editor/world/settlements/view/interior/PlankFloor.js';

function recorder() {
  const quads = [];
  const slabs = [];
  return {
    quads,
    slabs,
    paints: [],
    quad(...args) {
      quads.push(args.slice(0, 4));
      this.paints.push(args[5]);
    },
    slab: (...args) => slabs.push(args),
  };
}

test('a plank floor is the same boards for the same seed, inside the room and under the rugs', () => {
  const a = recorder();
  const count = plankFloor(a, -2.4, 2.4, -2, 2, 1, [0.46, 0.33, 0.22], 7);
  const b = recorder();
  plankFloor(b, -2.4, 2.4, -2, 2, 1, [0.46, 0.33, 0.22], 7);
  assert.deepEqual(a.quads, b.quads);
  assert.ok(a.quads.length > count, 'boards are cut into pieces for the shading to follow');
  assert.ok(count > 20 && count < 80, `${count} boards in a 4.8 × 4 m room`);
  assert.equal(a.slabs.length, 1, 'one dark void under the boards');
  for (const quad of a.quads) {
    for (const [x, y, z] of quad) {
      assert.ok(x >= -2.4 - 1e-9 && x <= 2.4 + 1e-9 && z >= -2 - 1e-9 && z <= 2 + 1e-9, 'board corner outside the room');
      // Rugs and hearth flags lie 12 mm above the floor.
      assert.ok(y < 1.012 && y > 1 - PLANK_FLOOR.void, `board corner at ${y}`);
    }
  }
  // Joints are staggered: boards do not all end on the same line.
  const ends = new Set(a.quads.map((quad) => quad[2][0].toFixed(2)));
  assert.ok(ends.size > count / 2);
});

test('boards run along the longer side of the room', () => {
  const deep = recorder();
  plankFloor(deep, 0, 2, 0, 6, 0, [1, 1, 1], 3);
  // a→b crosses the board and a→d runs along it, so the texture's v (its grain) follows the board.
  for (const [a, b, , d] of deep.quads) {
    assert.equal(a[0], d[0], 'a board in a deep room runs along z');
    assert.equal(a[2], b[2], 'its first edge crosses the board');
  }
});

test('the floor is darker at the walls and paler along the worn path', () => {
  const floor = recorder();
  plankFloor(floor, 0, 4, 0, 4, 0, [0.5, 0.35, 0.2], 11, { from: [2, 4], to: [2, 1] });
  const paint = floor.paints[0];
  const at = (x, z) => [...paint([x, 0, z])];
  const brightness = ([r, g, bl]) => r + g + bl;
  const spread = ([r, g, bl]) => Math.max(r, g, bl) - Math.min(r, g, bl);
  const wall = at(0.02, 2);
  const open = at(1, 2);
  const worn = at(2, 2);
  assert.ok(brightness(wall) < brightness(open) * 0.7, 'dirt gathers at the wall');
  assert.ok(brightness(worn) > brightness(open), 'the path is lighter');
  assert.ok(spread(worn) / brightness(worn) < spread(open) / brightness(open), 'and paler');
});
