import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bedUnder, heightOverGround, standOn } from '../src/editor/locations/generators/iceGroundRules.js';
import { iceRipplePixels, iceStructurePixels } from '../src/editor/locations/materials/ice/iceTextureData.js';

/** Flat ground at y = 0 west of x = 2, a cliff down to y = -5 beyond it. */
const ground = (x) => (x < 2 ? 0 : -5);

test('a piece lies on the lowest ground under it and never over an edge', () => {
  assert.equal(bedUnder(ground, 0, 0, 1), 0);
  assert.equal(bedUnder(ground, 1.8, 0, 1), null);
  assert.equal(bedUnder((x) => x * 0.2, 0, 0, 1), 0.7 * -0.2);
});

test('a thing that does not fit where it was meant to go stands at the nearest place that carries it', () => {
  const b = { terrainAt: (x) => ground(x) };
  const stand = standOn(b, { x: 2, y: 0, z: 0 }, 1);
  assert.ok(stand.x < 2 && stand.y === 0);
  assert.equal(standOn({ terrainAt: () => null }, { x: 0, y: 0, z: 0 }, 1), null);
});

test('the height of a face over the ground is read from the volume', () => {
  const grid = { voxel: 0.5, sample: (x, y) => y };
  const wall = { x: 1, y: 0, z: 0 };
  assert.ok(Math.abs(heightOverGround(grid, { x: 0, y: 3, z: 0 }, wall) - 3) <= grid.voxel);
  assert.equal(heightOverGround(grid, { x: 0, y: 40, z: 0 }, wall), 6);
});

test('the ice maps are the same every time, and tile without a seam', () => {
  for (const make of [iceRipplePixels, iceStructurePixels]) {
    const { data, size } = make();
    assert.equal(data.length, size * size * 4);
    assert.deepEqual(Buffer.from(make().data.buffer).compare(Buffer.from(data.buffer)), 0);
    // Across the edge a channel changes no more than it does between neighbours inside.
    const step = (from, to) => {
      let sum = 0;
      for (let y = 0; y < size; y += 1) for (let c = 0; c < 4; c += 1) sum += Math.abs(data[(y * size + from) * 4 + c] - data[(y * size + to) * 4 + c]);
      return sum;
    };
    let inside = 0;
    for (let x = 0; x < 64; x += 1) inside = Math.max(inside, step(x, x + 1));
    assert.ok(step(size - 1, 0) <= inside * 1.5);
  }
});
