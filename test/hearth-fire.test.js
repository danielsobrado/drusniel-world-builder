import assert from 'node:assert/strict';
import test from 'node:test';
import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';
import { candleFlame, hearthFire } from '../src/editor/world/settlements/view/interior/HearthFire.js';

function built(draw) {
  const builder = new InteriorBuilder();
  builder.enter({ x: 4, z: -3, yaw: 0.7 }, [{ at: [0, 0.5, 0.5], color: [1, 0.5, 0.2], strength: 3, radius: 1 }]);
  draw(builder);
  return Object.fromEntries(builder.arrays().map((group) => [group.materialKey, group]));
}

test('a hearth fire is logs on coals, flame cards and sparks, laid the same every time', () => {
  const fire = built((b) => hearthFire(b, 0, 0, 1));
  for (const key of ['ember', 'flame', 'sparks', 'plain']) assert.ok(fire[key]?.positions.length > 0, `no ${key}`);
  // The cards carry 0..1 across them and a seed in [0, 1); no light is baked into them.
  for (const key of ['flame', 'sparks']) {
    const { uvs, sky, fire: light } = fire[key];
    assert.ok(uvs.every((value) => value === 0 || value === 1));
    assert.ok(sky.every((seed) => seed >= 0 && seed < 1));
    assert.ok(light.every((value) => value === 0));
  }
  // The coals take the room's light like any surface; the cracks' glow is the material's.
  assert.ok(fire.ember.fire.some((value) => value > 0));
  const again = built((b) => hearthFire(b, 0, 0, 1));
  assert.deepEqual([...again.flame.positions], [...fire.flame.positions]);
  assert.deepEqual([...again.sparks.sky], [...fire.sparks.sky]);
});

test('each flame and spark uses two triangles confined to its own four corners', () => {
  const batches = built(b => {
    hearthFire(b, 0, 0, 1);
    candleFlame(b, 2, 1, -3);
  });
  for (const { positions, indices } of [batches.flame, batches.sparks]) {
    assert.equal(indices.length, positions.length / 12 * 6);
    for (let first = 0; first < positions.length / 3; first += 4) {
      const offset = first / 4 * 6;
      assert.deepEqual([...indices.subarray(offset, offset + 6)], [first, first + 1, first + 2, first, first + 2, first + 3]);
    }
  }
});

test('a candle flame is two crossed cards standing on its wick', () => {
  const { flame } = built((b) => candleFlame(b, 0, 1, 0));
  assert.equal(flame.positions.length / 3, 8);
  const heights = [];
  for (let index = 1; index < flame.positions.length; index += 3) heights.push(flame.positions[index]);
  assert.ok(Math.abs(Math.min(...heights) - 1) < 1e-6 && Math.abs(Math.max(...heights) - 1.1) < 1e-6);
});

test('a chipped stone stays inside its box and wears every arris', async () => {
  const { chippedStone } = await import('../src/editor/world/settlements/view/interior/ChippedStone.js');
  const { stone } = built((b) => { b.use('stone'); chippedStone(b, 0, 0.6, 0, 0.4, 1, 1.3, [0.5, 0.5, 0.5]); });
  const builder = new InteriorBuilder();
  builder.enter({ x: 0, z: 0, yaw: 0 }, []);
  builder.use('stone');
  chippedStone(builder, 0, 0.6, 0, 0.4, 1, 1.3, [0.5, 0.5, 0.5], { underside: true });
  const [group] = builder.arrays();
  const p = group.positions;
  for (let index = 0; index < p.length; index += 3) {
    // Settlement-local z is minus the frame's z.
    assert.ok(p[index] >= -1e-6 && p[index] <= 0.6 + 1e-6);
    assert.ok(p[index + 1] >= 1 - 1e-6 && p[index + 1] <= 1.3 + 1e-6);
    assert.ok(-p[index + 2] >= -1e-6 && -p[index + 2] <= 0.4 + 1e-6);
  }
  // Six faces, twelve arrises, eight corners.
  assert.equal(group.positions.length / 3, 6 * 4 + 12 * 4 + 8 * 3);
  assert.ok(stone.positions.length < group.positions.length);
});
