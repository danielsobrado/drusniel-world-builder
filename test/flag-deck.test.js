import assert from 'node:assert/strict';
import { test } from 'node:test';

import { flagDeck } from '../src/editor/locations/generators/flagDeck.js';

const lay = (a, c, width) => {
  const flags = [];
  flagDeck({ prop: (material, geometry, tint) => { geometry.computeBoundingBox(); flags.push({ box: geometry.boundingBox, tint }); } }, a, c, width, { material: 'masonry', tint: 0xffffff });
  return flags;
};

test('a flagstone deck covers its width, and no stone stands out of the line one walks on', () => {
  for (const [width, length] of [[6.4, 12], [3, 31], [5, 2]]) {
    const flags = lay({ x: 4, y: 2, z: 0 }, { x: 4, y: 2, z: -length }, width);
    for (const { box } of flags) {
      assert.ok(box.max.y <= 2.03 && box.max.y > 1.93, `top at ${box.max.y}`);
      assert.ok(box.max.x - box.min.x > 0.45, 'a sliver of a flag');
      assert.ok(box.min.x > 4 - width / 2 - 0.05 && box.max.x < 4 + width / 2 + 0.05);
    }
    const area = flags.reduce((sum, { box }) => sum + (box.max.x - box.min.x) * (box.max.z - box.min.z), 0);
    assert.ok(area > width * length * 0.85 && area < width * length * 1.08, `${area} of ${width * length}`);
    assert.ok(length < 3 || new Set(flags.map(({ tint }) => tint)).size > 5, 'flags of one tone');
  }
});

test('the same bridge has the same deck every time, and another place another', () => {
  const at = (x) => lay({ x, y: 0, z: 0 }, { x, y: 0, z: -9 }, 5).map(({ tint }) => tint).join();
  assert.equal(at(1), at(1));
  assert.notEqual(at(1), at(14));
});
