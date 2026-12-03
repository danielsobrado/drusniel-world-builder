import assert from 'node:assert/strict';
import test from 'node:test';
import { RegionalMorphologyField } from '../src/editor/world/mountains/RegionalMorphologyField.js';

function tile(originX, originZ, value) {
  return { originX, originZ, width: 9, height: 9, spacingMeters: 64,
    elevation: new Float32Array(81).fill(value) };
}
const options = { edgeBlendMeters: 128, blendMode: 'separable-v1' };
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);

test('regional index keeps canonical order and excludes unrelated tiles', () => {
  const tiles = [];
  for (let z = -10; z < 10; z += 1) {
    for (let x = -10; x < 10; x += 1) tiles.push(tile(x * 384, z * 384, x + z));
  }
  const indexed = new RegionalMorphologyField(tiles, options);
  const reverse = new RegionalMorphologyField([...tiles].reverse(), options);
  for (let x = -4000; x < 4000; x += 313) {
    for (let z = -4000; z < 4000; z += 419) {
      const covering = indexed.regions.filter(r => x >= r.originX && x <= r.maxX && z >= r.originZ && z <= r.maxZ);
      assert.deepEqual(indexed.candidates(x, z).filter(r => covering.includes(r)), covering);
      assert.equal(indexed.regionAt(x, z), covering[0] ?? null);
      assert.deepEqual(indexed.sample(x, z), reverse.sample(x, z));
      assert.ok(indexed.candidates(x, z).length <= 16);
    }
  }
  assert.equal(indexed.candidates(100000, 100000).length, 0);
  indexed.addRegion(tile(100000, 100000, 72));
  assert.equal(indexed.sample(100256, 100256).elevation, 72);
});

test('separable weights preserve constant exterior feather across shared edges', () => {
  const tiles = [tile(0, 0, 100), tile(384, 0, 200)];
  const field = new RegionalMorphologyField(tiles, options);
  for (let x = 320; x <= 580; x += 4) close(field.sample(x, 64).weight, 0.5);
  close(field.sample(448, 64).elevation, 150);
  const old = new RegionalMorphologyField(tiles, { edgeBlendMeters: 128 });
  close(old.sample(448, 64).weight, 1);
});

test('four-way overlaps form a smooth bilinear partition of unity', () => {
  const tiles = [tile(0, 0, 100), tile(384, 0, 200), tile(0, 384, 300), tile(384, 384, 400)];
  const field = new RegionalMorphologyField(tiles, options);
  const smooth = t => t * t * (3 - 2 * t);
  for (let i = 0; i <= 8; i += 1) {
    for (let j = 0; j <= 8; j += 1) {
      const x = 384 + i * 16, z = 384 + j * 16;
      const result = field.sample(x, z);
      close(result.weight, 1);
      close(result.elevation, 100 + 100 * smooth(i / 8) + 200 * smooth(j / 8));
    }
  }
});
