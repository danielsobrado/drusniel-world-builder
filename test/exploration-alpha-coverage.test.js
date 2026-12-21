import test from 'node:test';
import assert from 'node:assert/strict';
import { foliageMipmaps } from '../src/editor/stylized/impostor/alphaCoverage.js';
import { buildFoliageMips } from '../scripts/lib/build-foliage-mips.mjs';

function coverage(level, cutoff = 0.35) {
  let covered = 0;
  for (let index = 3; index < level.data.length; index += 4) {
    if (level.data[index] / 255 >= cutoff) covered += 1;
  }
  return covered / (level.width * level.height);
}

test('foliage mipmaps retain cutout coverage while reducing to 1x1', () => {
  const data = new Uint8Array(4 * 4 * 4);
  for (let pixel = 0; pixel < 16; pixel += 1) {
    const offset = pixel * 4;
    data[offset] = 80;
    data[offset + 1] = 150;
    data[offset + 2] = 60;
    data[offset + 3] = pixel < 8 ? 255 : 0;
  }

  const levels = foliageMipmaps(data, 4, 4);
  assert.deepEqual(levels.map(({ width, height }) => [width, height]), [[4, 4], [2, 2], [1, 1]]);
  assert.ok(coverage(levels[1]) >= 0.5);
  assert.equal(levels.at(-1).data.length, 4);
});

test('coarse cutouts select the nearest attainable coverage', () => {
  // The fully covered pair survives. At 2x1 the other alpha bin is shared by
  // a third source pixel, so preserving 75% exactly is impossible.
  const data = Uint8Array.of(
    80, 150, 60, 255, 80, 150, 60, 255,
    80, 150, 60, 255, 80, 150, 60, 0,
  );
  const levels = buildFoliageMips(data, 4, 1, 0.6);
  assert.equal(coverage(levels[1], 0.6), 0.5);
  assert.equal(levels[1].data[3], 255);
});

test('foliage mips average colour in linear light and retain padded RGB', () => {
  const blackWhite = Uint8Array.of(0, 0, 0, 255, 255, 255, 255, 255);
  const padded = Uint8Array.of(90, 140, 60, 0, 90, 140, 60, 0);
  assert.deepEqual([...buildFoliageMips(blackWhite, 2, 1, 0.5)[1].data], [188, 188, 188, 255]);
  assert.deepEqual([...buildFoliageMips(padded, 2, 1, 0.5)[1].data], [90, 140, 60, 0]);
});

test('a level a texel short of its coverage lifts tied texels one at a time', () => {
  // 8x1 with 6 of 8 covered (75 %). At 4x1 the two half-alpha texels tie at one bin, so a
  // single scale gives 2 or 4 of 3: lift one of the tied pair, the first by index.
  const px = a => [80, 150, 60, a];
  const data = Uint8Array.from([
    ...px(255), ...px(255), ...px(255), ...px(255), ...px(255), ...px(0), ...px(255), ...px(0),
  ]);
  const levels = buildFoliageMips(data, 8, 1, 0.6);
  assert.equal(coverage(levels[1], 0.6), 0.75);
  assert.deepEqual([...levels[1].data].filter((_, i) => i % 4 === 3).map(a => a >= 153), [true, true, true, false]);
});
