import test from 'node:test';
import assert from 'node:assert/strict';
import { compareGallerySheets, perceptualFailures, treeProxyFallbackOnly } from '../scripts/lib/vegetation-lod-perceptual.mjs';

const BG = [48, 56, 50];

function sheet(tileSize, tiles, paint) {
  const width = tileSize * tiles;
  const data = new Uint8Array(width * tileSize * 4);
  for (let y = 0; y < tileSize; y++) {
    for (let x = 0; x < width; x++) {
      const colour = paint(Math.floor(x / tileSize), x % tileSize, y) ?? BG;
      data.set([...colour, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height: tileSize };
}

test('identical tiles compare as a perfect match', () => {
  const near = sheet(8, 2, (t, x, y) => (x >= 2 && x < 6 && y >= 2 && y < 6 ? [100, 120, 80] : null));
  const [a, b] = compareGallerySheets(near.data, near.data, near.width, near.height);
  for (const m of [a, b]) {
    assert.equal(m.nearPixels, 16);
    assert.equal(m.lumaRatio, 1);
    assert.equal(m.areaRatio, 1);
    assert.equal(m.iou, 1);
  }
  assert.deepEqual(perceptualFailures(a, 'tree'), []);
});

test('a brighter, larger, shifted proxy reports luma, area and IoU per tile', () => {
  // Tile 0: near 2x2 at (1,1); proxy 2x4 at (1,1) twice as bright. Tile 1 empty proxy.
  const near = sheet(6, 2, (t, x, y) => (x >= 1 && x < 3 && y >= 1 && y < 3 ? [100, 60, 40] : null));
  const proxy = sheet(6, 2, (t, x, y) => (t === 0 && x >= 1 && x < 3 && y >= 1 && y < 5 ? [200, 120, 80] : null));
  const [first, second] = compareGallerySheets(near.data, proxy.data, near.width, near.height);
  assert.equal(first.areaRatio, 2);
  assert.equal(first.iou, 0.5);
  assert.ok(Math.abs(first.lumaRatio - 2) < 1e-9);
  assert.deepEqual(perceptualFailures(first, 'clustered-low-poly-canopy'), ['luma', 'area']);
  assert.equal(second.proxyPixels, 0);
  assert.equal(second.iou, 0);
});

test('background tolerance ignores antialiased fringe near the corner colour', () => {
  const near = sheet(4, 1, (t, x) => (x === 2 ? [BG[0] + 3, BG[1], BG[2]] : null));
  const [m] = compareGallerySheets(near.data, near.data, near.width, near.height);
  assert.equal(m.nearPixels, 0);
});

test('unknown proxy kinds are rejected rather than silently passed', () => {
  assert.throws(() => perceptualFailures({ lumaRatio: 1, areaRatio: 1, iou: 1 }, 'mystery'));
});

test('tree proxies are fallback-only while their band is collapsed onto the mesh ring', () => {
  assert.equal(treeProxyFallbackOnly({ meshRadius: 1, proxyRadius: 1 }), true);
  assert.equal(treeProxyFallbackOnly({ meshRadius: 1, proxyRadius: 3 }), false);
  assert.equal(treeProxyFallbackOnly({}), false);
});
