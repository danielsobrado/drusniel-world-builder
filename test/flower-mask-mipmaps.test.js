import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { flowerMaskMipmaps } from '../src/editor/stylized/flowerMaskMipmaps.js';

const CUT = 0.5 * 255;

test('a flower keeps its stem under its head at a distance', async () => {
  const { data, info } = await sharp('public/assets/textures/meadow-flowers/setA-mask.png').extractChannel(0).raw().toBuffer({ resolveWithObject: true });
  for (const { data: level, width, height } of flowerMaskMipmaps(data, info.width, info.height).slice(0, 5)) {
    // The first species' side card is the left quarter; its bare stem runs between the head and the ground.
    const rows = Array.from({ length: Math.floor(height * 0.7) }, (_, y) => y + Math.ceil(height * 0.2));
    const cut = rows.filter((y) => !level.subarray(y * width, y * width + width / 4).some((value) => value >= CUT));
    assert.equal(cut.length, 0, `${width} px: the stem is cut in ${cut.length} of ${rows.length} rows`);
  }
});

test('the mask ends in one texel and stays open between the flowers', () => {
  const size = 64, data = new Uint8Array(size * size);
  for (let y = 0; y < size; y += 1) data[y * size + 10] = 255;
  const levels = flowerMaskMipmaps(data, size, size);
  assert.deepEqual([levels.at(-1).width, levels.at(-1).height], [1, 1]);
  const { data: third, width } = levels[3];
  assert.ok(third[1] >= CUT && third[width - 1] === 0);
});
