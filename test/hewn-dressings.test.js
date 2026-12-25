import assert from 'node:assert/strict';
import test from 'node:test';
import { createRandom } from '../src/editor/workshop/ProceduralRandom.js';
import { archStones, dressingThickness, jambStones, layCorner, lintelStones, openingStones } from '../src/editor/workshop/ProceduralWorkshopDressings.js';
import { addHewnStone, hewnOutline } from '../src/editor/workshop/ProceduralWorkshopHewnStone.js';

const recipe = { seed: 11, height: 7, detail: 2, weathering: 0.3, irregularity: 0.24, style: 'grey', archetype: 'gatehouse' };
const gate = { centerX: 0.5, bottom: 0, width: 2.8, springHeight: 2.15, radius: 1.4, door: true };
const window_ = { centerX: 0, bottom: 4, width: 0.55, springHeight: 0.72, radius: 0.275 };
const inWorld = ({ x, y, roll, corners }) => corners.map(([u, v]) => [x + Math.cos(roll) * u - Math.sin(roll) * v, y + Math.sin(roll) * u + Math.cos(roll) * v]);
/** How deep a point lies inside an arched opening, metres; negative outside it. */
const within = (o, [x, y]) => (y <= o.bottom + o.springHeight ? Math.min(o.width / 2 - Math.abs(x - o.centerX), y - o.bottom)
  : o.radius - Math.hypot(x - o.centerX, y - o.bottom - o.springHeight));

test('no dressed stone reaches into the opening it stands round', () => {
  for (const opening of [gate, window_]) {
    for (let seed = 1; seed <= 40; seed += 1) {
      for (const stone of openingStones(opening, createRandom(seed))) {
        for (const point of inWorld(stone)) assert.ok(within(opening, point) < 0.02, `seed ${seed}: ${within(opening, point)}`);
      }
    }
  }
});

test('jambs take long and short stones by turns and fill their height, and no two are alike', () => {
  const thickness = dressingThickness(gate.width), stones = jambStones(gate, thickness, createRandom(3));
  const side = stones.slice(0, stones.length / 2).map(({ corners }) => ({ width: Math.max(...corners.map(([x]) => x)) * 2, tall: corners[2][1] - corners[1][1] }));
  for (let row = 1; row < side.length; row += 1) assert.ok(Math.abs(side[row].width - side[row - 1].width) > thickness * 0.2);
  assert.ok(side.reduce((sum, { tall }) => sum + tall, 0) > gate.springHeight * 0.9);
  assert.equal(new Set(side.map(({ tall }) => tall.toFixed(3))).size, side.length);
});

test('an arch and a lintel have an odd number of uneven stones, the middle one the tallest', () => {
  const tallest = (stones) => stones.map(({ corners }) => Math.max(...corners.map(([, y]) => y)) - Math.min(...corners.map(([, y]) => y)));
  for (let seed = 1; seed <= 20; seed += 1) {
    for (const stones of [archStones(gate, 0.5, createRandom(seed)), lintelStones({ centerX: 0, y: 2, width: 1.2 }, 0.3, createRandom(seed))]) {
      const heights = tallest(stones);
      assert.equal(stones.length % 2, 1);
      assert.equal(heights.indexOf(Math.max(...heights)), (stones.length - 1) / 2);
    }
  }
});

test('a hewn stone stays inside its quad and is the same every time', () => {
  const corners = [[-0.4, -0.2], [0.4, -0.2], [0.4, 0.2], [-0.4, 0.2]];
  for (let seed = 1; seed <= 60; seed += 1) {
    for (const [x, y] of hewnOutline(corners, createRandom(seed))) assert.ok(Math.abs(x) <= 0.4 + 1e-9 && Math.abs(y) <= 0.2 + 1e-9);
  }
  const lay = () => addHewnStone([], recipe, { corners, depth: 0.3, position: [0, 1, 0] }, 7, { wraps: true });
  const [first, second] = [lay(), lay()];
  assert.deepEqual(first.getAttribute('position').array, second.getAttribute('position').array);
  for (const name of ['normal', 'uv', 'color']) assert.ok(first.getAttribute(name).array.every(Number.isFinite), name);
  // Every face looks outwards: the volume its triangles enclose is positive, and about that of its quad.
  const at = first.getAttribute('position').array;
  let volume = 0;
  for (let i = 0; i < at.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = at.slice(i, i + 9);
    volume += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
  }
  assert.ok(volume > 0.8 * 0.4 * 0.3 * 0.7 && volume < 0.8 * 0.4 * 0.31, String(volume));
});

test('corner stones stand proud of both walls, whichever way the corner turns', () => {
  for (const [yaw, side, x, z] of [[0, 1, 1, 1], [0, -1, -1, 1], [Math.PI, -1, 1, -1], [Math.PI, 1, -1, -1], [Math.PI / 2, -1, 1, 1]]) {
    const stones = [];
    layCorner(stones, recipe, { corner: [x * 3, z * 2], yaw, side, height: 5, seedOffset: 40 });
    for (const stone of stones) {
      stone.computeBoundingBox();
      const { min, max } = stone.boundingBox, outX = x > 0 ? max.x - 3 : -3 - min.x, outZ = z > 0 ? max.z - 2 : -2 - min.z;
      assert.ok(outX > 0.02 && outX < 0.25 && outZ > 0.02 && outZ < 0.25, `yaw ${yaw}, side ${side}: ${outX}, ${outZ}`);
    }
  }
});

test('an arch close under a floor keeps its keystone below it', () => {
  for (const stone of openingStones(gate, createRandom(5), { ceiling: 3.95 })) {
    for (const [, y] of inWorld(stone)) assert.ok(y <= 3.95 + 0.02, String(y));
  }
});
