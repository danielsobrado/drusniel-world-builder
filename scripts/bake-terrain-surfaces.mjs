#!/usr/bin/env node
/**
 * Bakes the terrain's ground detail, leaf litter and snow grain from Procedural Texture Lab surfaces
 * (config/terrain-surface-bake.yaml).
 *
 * Usage: npm run bake:terrain-surfaces [-- --only ground|floor|snow]
 * Set CHROME_BIN to use a Chromium other than Playwright's own.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import yaml from 'js-yaml';
import sharp from 'sharp';
import { TERRAIN_MATERIAL_FAMILIES } from '../src/editor/materials/TerrainMaterialFamilyConstants.js';
import { GROUND_LAYER_MEAN } from '../src/editor/stylized/path/groundLayerIds.js';
import { channelStatistics, matchStatistics, neutralLayer, surfaceDetail } from './lib/surface-detail-math.mjs';
import { withSurfaceBaker } from './lib/surface-bake-browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readYaml = (file) => yaml.load(fs.readFileSync(path.join(root, file), 'utf8'));
const config = readYaml('config/terrain-surface-bake.yaml');
const { families } = readYaml('config/terrain-material-bake.yaml');
const { values: { only } } = parseArgs({ options: { only: { type: 'string' } } });
const toBytes = (values) => Buffer.from(Uint8Array.from(values, (value) => Math.round(value * 255)));

function output(file) {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  return target;
}

/** One column of squares, a square a layer, in the atlas's own layer order. */
async function bakeGround(bake) {
  const { file, resolution, occlusion, relief } = config.ground;
  const layers = [];
  for (const family of TERRAIN_MATERIAL_FAMILIES) {
    const { variants, deviation, chroma } = config.ground.families[family];
    if (variants.length !== families.variantsPerFamily) {
      throw new Error(`Terrain family ${family} needs ${families.variantsPerFamily} variants, not ${variants.length}.`);
    }
    for (const variant of variants) {
      const maps = await bake({ ...variant, tileMetres: families.mesoScaleMeters }, config.bakeSize);
      layers.push(toBytes(surfaceDetail(maps, config.bakeSize, resolution, { occlusion, relief, deviation, chroma })));
      console.log(`${family}: ${variant.surface} #${variant.seed}`);
    }
  }
  await sharp(Buffer.concat(layers), { raw: { width: resolution, height: resolution * layers.length, channels: 3 } })
    .webp({ quality: 92, smartSubsample: true, effort: 6 }).toFile(output(file));
}

/** Each layer replaces the scan of its name in the terrain's ground layers. */
async function bakeFloor(bake) {
  const { directory, tileMetres, size, bakeSize, occlusion, relief, layers } = config.floor;
  for (const [name, { deviation, chroma, ...recipe }] of Object.entries(layers)) {
    const maps = await bake({ ...recipe, tileMetres }, bakeSize);
    const detail = surfaceDetail(maps, bakeSize, size, { occlusion, relief, deviation, chroma });
    await sharp(toBytes(neutralLayer(detail, GROUND_LAYER_MEAN)), { raw: { width: size, height: size, channels: 3 } })
      .webp({ quality: 88 }).toFile(output(path.join(directory, `${name}.webp`)));
    console.log(`floor ${name}: ${recipe.surface} #${recipe.seed}`);
  }
}

const plane = (bytes, channel) => Float32Array.from({ length: bytes.length / 4 }, (_, index) => bytes[index * 4 + channel] / 255);
const interleave = (planes) => toBytes(Float32Array.from({ length: planes[0].length * planes.length }, (_, at) => planes[at % planes.length][Math.floor(at / planes.length)]));

async function bakeSnow(bake) {
  const { directory, match, ...recipe } = config.snow;
  const size = config.bakeSize;
  const { color, normal, arm } = await bake(recipe, size);
  const write = (planes, file, options) => sharp(interleave(planes), { raw: { width: size, height: size, channels: 3 } })
    .jpeg({ mozjpeg: true, ...options }).toFile(output(path.join(directory, file)));

  await write([0, 1, 2].map((channel) => matchStatistics(plane(color, channel), match.color.mean[channel], match.color.deviation[channel])),
    'snow-grain-color.jpg', { quality: 84 });

  const slopes = [0, 1].map((channel) => plane(normal, channel).map((value) => value * 2 - 1));
  const spread = Math.max(...slopes.map((values) => channelStatistics(values).deviation));
  const [x, y] = slopes.map((values) => values.map((value) => Math.max(-0.7, Math.min(0.7, value * match.normal.deviation * 2 / spread))));
  const z = x.map((value, index) => Math.sqrt(1 - value ** 2 - y[index] ** 2));
  await write([x, y, z].map((values) => values.map((value) => value * 0.5 + 0.5)), 'snow-grain-normal.jpg', { quality: 90, chromaSubsampling: '4:4:4' });

  await write([[arm, 0, match.occlusion], [arm, 1, match.roughness], [color, 3, match.height]]
    .map(([bytes, channel, { mean, deviation }]) => matchStatistics(plane(bytes, channel), mean, deviation)),
  'snow-grain-ao-rough-height.jpg', { quality: 90, chromaSubsampling: '4:4:4' });
  console.log(`snow: ${recipe.surface} #${recipe.seed}`);
}

await withSurfaceBaker(async (bake) => {
  for (const [name, work] of Object.entries({ ground: bakeGround, floor: bakeFloor, snow: bakeSnow })) {
    if (!only || only === name) await work(bake);
  }
});
