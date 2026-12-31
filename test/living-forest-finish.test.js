import assert from 'node:assert/strict';
import test from 'node:test';
import { CinematicFocus } from '../src/render/postprocessing/CinematicFocus.js';
import { normalizePostProcessingSettings } from '../src/render/postprocessing/PostProcessingSettings.js';
import { ForestRegions } from '../src/editor/stylized/forest/ForestRegions.js';
import { ForestWindWindow } from '../src/editor/stylized/forest/ForestWindWindow.js';
import { canopyRanges, reduceCanopy, standMean } from '../src/editor/stylized/hlod/CanopyDetail.js';
import { aggregateCanopyClusters } from '../src/editor/stylized/lod/canopyCluster.js';

test('shelter follows snapped gust texels across a border, clearing recycled pages', () => {
  const window = new ForestWindWindow(4, 4);
  const slot = (west, value) => {
    const page = {};
    const tile = { size: 2, west, north: 2, span: 4, data: new Uint8Array(32).fill(value) };
    return { descriptor: { key: west }, page, pageRevision: 1, livingForest: { key: west, revision: 1, page, tile } };
  };
  const left = slot(-4, 23), right = slot(0, 204);
  const center = { x: 0, z: 0 };
  assert.ok(window.update(center, [left, right]));
  assert.deepEqual([...window.data.slice(0, 4)], [23, 23, 204, 204]);
  assert.equal(window.update(center, [right, left]), false);
  left.pageRevision++;
  assert.ok(window.update(center, [left, right]));
  assert.deepEqual([...window.data.slice(0, 4)], [255, 255, 204, 204]);
  window.update({ x: 1, z: 0 }, [right]);
  assert.deepEqual([...window.data.slice(0, 4)], [255, 204, 204, 204]);
});

test('focus rejects one stray ray and resets for jumps, turns and missing subjects', () => {
  const result = normalizePostProcessingSettings({ depthOfField: { cinematicFocus: true, focusHz: 10 } });
  const settings = (result.settings ?? result).depthOfField;
  assert.equal(settings.enabled, false);
  const filter = new CinematicFocus();
  const camera = { position: { x: 0, y: 0, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } };
  let current = 10, rays = 0;
  const sample = (t, hit) => {
    current = filter.update(camera, t, settings, current, () => { rays++; return hit; });
    return current;
  };
  assert.equal(sample(0, 5), 5);
  sample(50, 100);
  assert.equal(rays, 1);
  assert.equal(sample(100, 100), 5);
  assert.equal(sample(200, 5), 5);
  sample(300, 5);
  sample(400, 12);
  assert.ok(sample(500, 12) > 5 && current < 12);
  camera.position.x += 40;
  assert.equal(sample(510, 30), 30);
  camera.quaternion.y = 1;
  camera.quaternion.w = 0;
  assert.equal(sample(520, 3), 3);
  assert.equal(sample(1000, null), settings.manualFocusMeters);
});

test('regional coefficients blend in canonical coordinates and key only local stand influences', () => {
  const profiles = { village: [0, 0, 0, 0], frostgard: [0, 0.1, 0.2, -0.1] };
  const regions = new ForestRegions({ profiles, radius: 100 });
  const site = { cellX: -1, cellZ: 2, loreRealm: 'frostgard' };
  const load = settlements => regions.sync({ tileSize: 5, generator: { source: { settlements } } });
  load([site]);
  assert.deepEqual(regions.sample(-5, -10, [0, 0, 0, 0]), profiles.frostgard);
  assert.deepEqual(regions.sample(95, -10, [0, 0, 0, 0]), profiles.village);
  const key = regions.standKey(-1, 0, 128);
  load([site, { ...site, cellX: 2000 }]);
  assert.deepEqual(regions.standKey(-1, 0, 128), key);
  load([]);
  assert.notDeepEqual(regions.standKey(-1, 0, 128), key);
});

test('stand means exclude dead crowns and weight colour and snow by crown area', () => {
  const placements = [1, 2, 4].map((scale, i) => ({ x: i, z: 0, height: 0, scale: 1, crownScale: scale,
    stableId: String(i), patchId: 'p', ageClass: i === 2 ? 'dead' : 'old', spacingRadius: 2 }));
  const [lobe] = aggregateCanopyClusters({ chunkX: 0, chunkZ: 0, placements,
    summarize: trees => standMean(trees, tree => ({ rgb: [tree.x, 0, 0], snow: tree.x })) });
  assert.equal(lobe.mean.rgb[0], 0.8);
  assert.equal(lobe.mean.snow, 0.8);
});

test('distant indices share the full vertices and hysteresis avoids toggling at the threshold', () => {
  const original = new Uint16Array(63 * 2);
  const positions = new Float32Array(30 * 3);
  positions[3] = 2;
  const ranges = canopyRanges(original, positions, 7);
  assert.equal(ranges.error, 2);
  assert.equal(ranges.coarse, 72);
  assert.ok(ranges.combined.slice(ranges.full).every((index, i) => Math.floor(index / 15) === Math.floor(i / 36)));
  const settings = { coarseErrorPixels: 2, hysteresis: 0.2 };
  assert.equal(reduceCanopy(1, false, settings), true);
  assert.equal(reduceCanopy(2, true, settings), true);
  assert.equal(reduceCanopy(2, false, settings), false);
  assert.equal(reduceCanopy(3, true, settings), false);
});
