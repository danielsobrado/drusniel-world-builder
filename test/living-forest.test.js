import { LivingForestCache } from '../src/editor/stylized/forest/LivingForestCache.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLivingForest, sampleLiving, paintSky, grassFloor, fernGate, flowerFloor, livingAtSlot,
  COVER, ROOT, SKY, LITTER, MOISTURE, DISTURBANCE, AGE, WIND,
} from '../src/editor/stylized/forest/LivingForest.js';

const settings = {
  size: 64, opacity: 0.8, skyReach: 4, skyMix: 0.25, windShelter: 0.5, slopeShelter: 0.1,
  distribution: { recovery: 0.25, thinning: 0.6, roots: 0.5, flowers: 0.5, ferns: 0.6 },
};
const tree = { x: 0, z: 0, crown: 6, root: 3, maturity: 0.9 };
const build = (chunkX, chunkZ, trees, size = 64) => buildLivingForest({
  chunkX, chunkZ, trees, span: 128, climate: Float32Array.from(Array(4).fill([0.8, 0.1, 0]).flat()),
  samples: 2, settings: { ...settings, size },
});

test('negative chunks, shared edges and corners agree in either build order', () => {
  const trees = [tree, { ...tree, x: 2, z: 4 }, { ...tree, x: -3, z: 17 }];
  for (const size of [64, 128]) {
    const left = build(-1, -1, trees, size), right = build(0, -1, trees, size);
    const south = build(0, 0, trees, size);
    for (const channel of [COVER, ROOT, AGE, DISTURBANCE, MOISTURE, SKY, LITTER, WIND]) {
      for (let z = 0; z <= 128; z += 0.5) {
        assert.equal(sampleLiving(left, 0, z, channel), sampleLiving(right, 0, z, channel));
      }
      assert.equal(sampleLiving(left, 0, 0, channel), sampleLiving(south, 0, 0, channel));
    }
    assert.deepEqual(build(-1, -1, trees, size).data, left.data);
    assert.equal(left.data.byteLength, size * size * 8);
  }
});

test('overlap multiplies transmission, clearing restores grass and sky, ferns prefer shade', () => {
  const closed = build(0, 0, [tree, tree]), open = build(0, 0, []);
  assert.equal(sampleLiving(closed, 0, 0, COVER), Math.round(0.96 * 255) / 255);
  assert.equal(sampleLiving(open, 0, 0, SKY), 1);
  assert.ok(grassFloor(closed, 0, 0, 0.5) < grassFloor(open, 0, 0, 0.5));
  assert.ok(fernGate(closed, 0, 0, 0.2) > fernGate(open, 0, 0, 0.2));
  assert.ok(flowerFloor(closed, 5, 0, 0.2) > flowerFloor(closed, 0, 0, 0.2));
  const pixels = new Uint8Array(128 * 128 * 4).fill(23);
  paintSky(pixels, 128, closed);
  assert.deepEqual([...pixels.slice(0, 3)], [23, 23, 23]);
  assert.equal(pixels[3], closed.data[SKY]);
  assert.equal(pixels.at(-1), 255);
});

test('recycled terrain slots cannot expose another page or revision', () => {
  const page = {}, tile = build(0, 0, []);
  const slot = { page, pageRevision: 1, descriptor: { key: 'a' }, livingForest: { key: 'a', revision: 1, tile, page } };
  assert.equal(livingAtSlot(slot), tile);
  assert.equal(livingAtSlot({ ...slot, page: {} }), null);
  assert.equal(livingAtSlot({ ...slot, pageRevision: 2 }), null);
  assert.equal(livingAtSlot({ ...slot, descriptor: { key: 'b' } }), null);
});

test('incomplete halo falls back, same-count replacement rejects stale jobs and warm reuse does no work', () => {
  const cache = new LivingForestCache({ ...settings, schema: 1, profile: 'test', rootReach: 3, matureScale: 1,
    dryMoisture: 0.3, bankReach: 20, occlusion: 0.2, bounce: 0.1 }, () => 1);
  const requests = [];
  cache.worker = { postMessage: input => requests.push(input), terminate() {} };
  const field = { sample: () => ({ moisture: 0.5 }) };
  const slot = { descriptor: { key: 'a', chunkX: 0, chunkZ: 0, centerWorldX: 64, centerWorldZ: -64 },
    page: {}, pageRevision: 0 };
  const empty = [];
  let neighbour = null;
  const store = { forestField: field, peek: () => empty, get: (x, z) => x === -1 && z === 0 ? neighbour : empty };
  const view = { chunkWorldSize: 128, config: {}, terrainView: { worldStore: { tileSize: 2 } },
    treeView: { manifestStore: store }, revisionTracker: { signature: () => 'same' } };
  const tick = () => { cache.beginScan(); return cache.update(view, slot, field); };
  assert.equal(tick(), null);
  assert.equal(requests.length, 0);
  neighbour = [{ x: -1, z: -1, spacingRadius: 4 }];
  tick();
  cache.pending.tile = buildLivingForest(requests[0]);
  neighbour = [{ x: -1, z: -8, spacingRadius: 4 }];
  assert.equal(tick(), null);
  cache.pending.tile = buildLivingForest(requests[1]);
  const current = tick();
  assert.ok(current);
  assert.equal(tick(), current);
  assert.equal(requests.length, 2);
  // Plants follow the whole set, once nothing more is on its way.
  view.terrainView.slots = [slot];
  store.queue = { size: 1 };
  cache.endScan(view);
  assert.equal(cache.settledAround(1, 1).size, 0);
  store.queue.size = 0;
  cache.endScan(view);
  const settled = cache.settled;
  assert.ok(cache.settledAround(1, 1).get('0:0') === current);
  assert.equal(cache.settledAround(2, 0).size, 0);
  assert.equal(cache.settledAround(1, 1, 7).size, 0, "another world's tiles are not served");
  tick();
  cache.endScan(view);
  assert.ok(cache.settled === settled, 'a quiet scan changes nothing');
  neighbour = [{ x: -1, z: -20, spacingRadius: 4 }];
  tick();
  cache.endScan(view);
  assert.ok(cache.settled === settled, 'the old tiles stay until the new ones are there');
  cache.pending.tile = buildLivingForest(requests[2]);
  const replaced = tick();
  cache.endScan(view);
  assert.ok(cache.settledAround(0, 0).get('0:0') === replaced);
  neighbour = null;
  assert.equal(tick(), null);
  cache.dispose();
});
