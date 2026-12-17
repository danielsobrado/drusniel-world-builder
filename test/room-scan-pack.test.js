import assert from 'node:assert/strict';
import test from 'node:test';
import { readProps } from '../scripts/lib/interior-review/baseline.mjs';
import { drawPropPiece } from '../src/editor/world/settlements/view/interior/RoomProps.js';
import { turnedWare } from '../src/editor/world/settlements/view/interior/TurnedWare.js';
import { SIDE_THICKNESS } from '../src/editor/world/settlements/view/interior/RoomShelves.js';

function placements(pack, piece, fitShelves) {
  const placements = [];
  const builder = {
    fitShelves,
    use() { return this; },
    mesh(prop, x, y, z, yaw, scale) { placements.push({ prop, x, y, z, yaw, scale }); },
  };
  assert.ok(drawPropPiece(builder, piece, 1.3, pack));
  return placements;
}

test('rotated scan wares stay inside short and tall shelf runs without dropping items', async () => {
  const pack = await readProps();
  const tolerance = 1e-6;
  for (let i = 0; i < 100; i++) {
    const x = i * 0.137, z = i * 0.317, length = [0.48, 0.8, 1.15, 1.5][i % 4];
    const piece = { type: 'shelves', x, z0: z - length / 2, z1: z + length / 2,
      height: i % 3 === 0 ? 0.8 : 1.7, facing: i % 2 ? 1 : -1, units: 1 };
    const control = placements(pack, piece, false);
    const fitted = placements(pack, piece, true);
    assert.equal(fitted.length, control.length);
    const shelf = fitted.pop();
    const depth = shelf.prop.size[2] * shelf.scale[2];
    for (const [k, item] of fitted.entries()) {
      assert.equal(item.yaw, control[k + 1].yaw);
      const { prop: { positions: p }, scale, yaw } = item;
      for (let j = 0; j < p.length; j += 3) {
        const u = item.x + Math.cos(yaw) * p[j] * scale[0] - Math.sin(yaw) * p[j + 2] * scale[2];
        const v = item.z - Math.sin(yaw) * p[j] * scale[0] - Math.cos(yaw) * p[j + 2] * scale[2];
        assert.ok(Math.abs(u - shelf.x) <= depth / 2 + tolerance);
        assert.ok(Math.abs(v - z) <= length / 2 - SIDE_THICKNESS + tolerance);
      }
    }
  }
});

test('turned bowls follow the plate surface without changing the source pack', async () => {
  const pack = await readProps();
  const plate = pack.props.get('plate-wood-01'), bowl = turnedWare('bowl');
  const original = plate.positions.slice();
  let checked = 0;
  for (let i = 0; i < 100; i++) {
    const piece = { type: 'tableware', x: i * 0.137, z: i * 0.317, y: 0.78 };
    const control = placements(pack, piece, false);
    if (control[0].prop !== plate) continue;
    const [dish, stand] = placements(pack, piece, true);
    assert.equal(dish.prop, bowl);
    const bottom = dish.y + bowl.minY * dish.scale[1];
    assert.ok(bottom > stand.y && bottom < stand.y + (plate.minY + plate.size[1]) * stand.scale[1]);
    assert.ok(stand.prop.positions.length <= turnedWare('plate').positions.length + 12);
    assert.ok(Math.abs(bottom - (stand.y + 0.01 * stand.scale[1])) < 1e-6);
    checked++;
  }
  assert.ok(checked > 0);
  assert.deepEqual(plate.positions, original);
});
