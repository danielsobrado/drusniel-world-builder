import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import sharp from 'sharp';
import { surfacePreset } from 'procedural-texture-lab/surface';
import { TERRAIN_MATERIAL_FAMILIES } from '../src/editor/materials/TerrainMaterialFamilyConstants.js';
import { GROUND_LAYER_MEAN } from '../src/editor/stylized/path/groundLayerIds.js';
import { resolvePathPaint } from '../src/editor/stylized/path/terrainPathPaint.js';
import { channelStatistics, matchStatistics, neutralLayer, shrink, srgbToLinear, surfaceDetail } from '../scripts/lib/surface-detail-math.mjs';

const read = (file) => yaml.load(fs.readFileSync(new URL(`../config/${file}`, import.meta.url), 'utf8'));
const bake = read('terrain-surface-bake.yaml');
const { families } = read('terrain-material-bake.yaml');

test('matching statistics reaches the mean and spread asked for without leaving the range', () => {
  const values = Float32Array.from({ length: 4096 }, (_, index) => ((index * 37) % 101) / 101);
  const matched = matchStatistics(values, 0.3, 0.05);
  const { mean, deviation } = channelStatistics(matched);
  assert.ok(Math.abs(mean - 0.3) < 1e-3 && Math.abs(deviation - 0.05) < 1e-3);
  assert.ok(matched.every((value) => value >= 0 && value <= 1));
});

test('shrinking keeps the mean and refuses a size that does not divide', () => {
  const values = Float32Array.from({ length: 64 }, (_, index) => index / 64);
  assert.ok(Math.abs(channelStatistics(shrink(values, 8, 2)).mean - channelStatistics(values).mean) < 1e-6);
  assert.throws(() => shrink(values, 8, 3), /do not divide/);
});

test('a featureless surface leaves the ground as it is', () => {
  const flat = new Uint8Array(16 * 16 * 4).fill(128);
  const detail = surfaceDetail({ color: flat, arm: flat }, 16, 8, { occlusion: 1, relief: 1, deviation: 0.2, chroma: 1 });
  assert.ok(detail.every((value) => Math.abs(value - 0.5) < 1e-3));
});

test('a neutral layer has the mean asked for in every channel', () => {
  const detail = Float32Array.from({ length: 3000 }, (_, index) => 0.4 + ((index * 7) % 20) / 100);
  const linear = neutralLayer(detail, 0.3).map(srgbToLinear);
  for (const channel of [0, 1, 2]) assert.ok(Math.abs(channelStatistics(linear, channel, 3).mean - 0.3) < 1e-3);
});

test('woodland floors are neutral, so each biome keeps its own colour', async () => {
  assert.equal(bake.floor.tileMetres, resolvePathPaint().repeatMeters);
  for (const name of ['litter', 'mossy']) {
    const { data, info } = await sharp(fileURLToPath(new URL(`../${bake.floor.directory}/${name}.webp`, import.meta.url)))
      .raw().toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height], [bake.floor.size, bake.floor.size]);
    const linear = Float32Array.from(data, (value) => srgbToLinear(value / 255));
    for (const channel of [0, 1, 2]) {
      const { mean } = channelStatistics(linear, channel, info.channels);
      assert.ok(Math.abs(mean - GROUND_LAYER_MEAN) < 0.01, `${name} tints channel ${channel}: ${mean}`);
    }
  }
});

test('the baked ground detail fits the terrain atlas and leaves its biomes their brightness', async () => {
  assert.equal(`public${families.detail.url}`, bake.ground.file);
  assert.equal(bake.ground.resolution, families.resolution);
  const { data, info } = await sharp(fileURLToPath(new URL(`../${bake.ground.file}`, import.meta.url))).raw().toBuffer({ resolveWithObject: true });
  const layers = TERRAIN_MATERIAL_FAMILIES.length * families.variantsPerFamily;
  assert.deepEqual([info.width, info.height], [families.resolution, families.resolution * layers]);
  const bytes = info.width ** 2 * info.channels;
  for (let layer = 0; layer < layers; layer += 1) {
    const square = data.subarray(layer * bytes, (layer + 1) * bytes);
    const { mean, deviation } = channelStatistics(square, 1, info.channels);
    assert.ok(Math.abs(mean / 255 - 0.5) < 0.02, `layer ${layer} is not neutral: ${mean}`);
    assert.ok(deviation / 255 > 0.02, `layer ${layer} is flat`);
  }
});

test('every baked terrain surface names a preset that exists', () => {
  const rows = [...Object.values(bake.ground.families).flatMap(({ variants }) => variants), ...Object.values(bake.floor.layers), bake.snow];
  for (const { surface } of rows) assert.ok(surfacePreset(surface).tileMetres > 0);
  assert.deepEqual(Object.keys(bake.ground.families), [...TERRAIN_MATERIAL_FAMILIES]);
});
