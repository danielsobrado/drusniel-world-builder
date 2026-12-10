#!/usr/bin/env node
/**
 * Runtime textures for live construction, made from the authored stone-wall
 * images in `assets/textures/stone-walls/`.
 *
 * `shell-stone-detail.png` is the stone pattern on the wall shell, the ribbon
 * that stands in for a wall in the far LOD band and before its masonry is
 * built. The shell keeps its per-style colour, so the texture carries only
 * relative brightness: luminance, with the broad moss and lighting blotches
 * removed (they would repeat visibly across a long wall), normalized to a fixed
 * mean and contrast, cross-faded so it tiles, and resized to a power of two.
 * `ConstructionShellDetail.js` divides by the same mean, so a shell's average
 * colour is unchanged.
 *
 * `stone-grain.webp` is the scanned micro-surface on near stones
 * (`StoneGrain.js`), from the CC0 scan in `assets/textures/stone-grain/`:
 * R brightness and B roughness, high-passed and normalized to the grain mean and
 * contrast, G the scan's height stretched to 0..1. The scan already tiles.
 *
 * Usage: npm run prepare:construction-textures
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import {
  SHELL_DETAIL_CONTRAST,
  SHELL_DETAIL_MEAN,
} from '../src/editor/construction/render/ConstructionShellDetailConfig.js';
import {
  STONE_GRAIN_CONTRAST,
  STONE_GRAIN_MEAN,
} from '../src/editor/workshop/StoneGrainConfig.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(rootDir, 'assets/textures/stone-walls/rubble-wall-mossy.png');
const OUTPUT = path.join(rootDir, 'public/assets/textures/construction/shell-stone-detail.png');

const SIZE = 512;
/** Width of the band where the image's far edge cross-fades into its near edge. */
const SEAM_BAND = 40;
/** Blur radius of the broad variation removed before normalizing. */
const HIGH_PASS_SIGMA = 48;
const FLOOR = 0.2;

async function readLuminance(file) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const values = new Float32Array(info.width * info.height);
  for (let index = 0; index < values.length; index += 1) {
    const offset = index * info.channels;
    values[index] = (0.2126 * data[offset] + 0.7152 * data[offset + 1] + 0.0722 * data[offset + 2]) / 255;
  }
  return { values, width: info.width, height: info.height };
}

async function blurred({ values, width, height }, sigma) {
  const bytes = Buffer.from(Array.from(values, (value) => Math.round(value * 255)));
  const { data } = await sharp(bytes, { raw: { width, height, channels: 1 } })
    .blur(sigma)
    .raw()
    .toBuffer({ resolveWithObject: true });
  return Float32Array.from(data, (value) => value / 255);
}

/** Remove the broad variation, keeping stones and crevices. */
async function highPass(image, sigma = HIGH_PASS_SIGMA) {
  const broad = await blurred(image, sigma);
  return { ...image, values: Float32Array.from(image.values, (value, index) => value - broad[index]) };
}

/**
 * Crop `SEAM_BAND` off both axes and fade the cropped strip back in over the
 * opposite edge, so the last column continues into the first and the image
 * tiles. Only that thin band shows two layers of stone at once.
 */
function makeTileable({ values, width, height }) {
  const tileWidth = width - SEAM_BAND;
  const tileHeight = height - SEAM_BAND;
  const at = (x, y) => values[y * width + x];
  const acrossX = (x, y) => {
    if (x >= SEAM_BAND) return at(x, y);
    const t = x / SEAM_BAND;
    return t * at(x, y) + (1 - t) * at(tileWidth + x, y);
  };
  const tiled = new Float32Array(tileWidth * tileHeight);
  for (let y = 0; y < tileHeight; y += 1) {
    for (let x = 0; x < tileWidth; x += 1) {
      const t = y >= SEAM_BAND ? 1 : y / SEAM_BAND;
      tiled[y * tileWidth + x] = t < 1
        ? t * acrossX(x, y) + (1 - t) * acrossX(x, tileHeight + y)
        : acrossX(x, y);
    }
  }
  return { values: tiled, width: tileWidth, height: tileHeight };
}

function normalize(values, target = SHELL_DETAIL_MEAN, contrast = SHELL_DETAIL_CONTRAST, floor = FLOOR) {
  let mean = 0;
  for (const value of values) mean += value;
  mean /= values.length;
  let variance = 0;
  for (const value of values) variance += (value - mean) ** 2;
  const deviation = Math.sqrt(variance / values.length) || 1;
  return Float32Array.from(values, (value) => (
    Math.min(1, Math.max(floor, target + ((value - mean) / deviation) * contrast))
  ));
}

const tile = makeTileable(await highPass(await readLuminance(SOURCE)));
const detail = normalize(tile.values);
fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
await sharp(Buffer.from(Array.from(detail, (value) => Math.round(value * 255))), {
  raw: { width: tile.width, height: tile.height, channels: 1 },
})
  .resize(SIZE, SIZE, { kernel: 'lanczos3' })
  .toColourspace('b-w')
  .png({ compressionLevel: 9 })
  .toFile(OUTPUT);
console.log(`Wrote ${path.relative(rootDir, OUTPUT)} (${SIZE}x${SIZE}, mean ${SHELL_DETAIL_MEAN})`);

const GRAIN_DIR = path.join(rootDir, 'assets/textures/stone-grain');
const GRAIN_OUTPUT = path.join(rootDir, 'public/assets/textures/construction/stone-grain.webp');
const GRAIN_SIZE = 1024;
/**
 * The grain's high-pass radius. 96 and later 320 were declared here but never reached
 * highPass, so the shipped grain was baked at the shell's 48; pinned to 48 to keep it.
 * Raising it widens the kept variation (320 ≈ 20 cm of the 1.23 m scan): a visual change.
 */
const GRAIN_HIGH_PASS_SIGMA = 48;

async function grainChannel(name, { flatten }) {
  const image = await readLuminance(path.join(GRAIN_DIR, name));
  if (flatten) return normalize((await highPass(image, GRAIN_HIGH_PASS_SIGMA)).values, STONE_GRAIN_MEAN, STONE_GRAIN_CONTRAST, 0.05);
  let low = Infinity;
  let high = -Infinity;
  for (const value of image.values) { low = Math.min(low, value); high = Math.max(high, value); }
  return Float32Array.from(image.values, (value) => (value - low) / ((high - low) || 1));
}

const red = await grainChannel('rough-concrete-diffuse.jpg', { flatten: true });
const green = await grainChannel('rough-concrete-displacement.jpg', { flatten: false });
const blue = await grainChannel('rough-concrete-rough.jpg', { flatten: true });
const { width: grainWidth, height: grainHeight } = await sharp(path.join(GRAIN_DIR, 'rough-concrete-diffuse.jpg')).metadata();
const packed = Buffer.alloc(red.length * 3);
for (let index = 0; index < red.length; index += 1) {
  packed[index * 3] = Math.round(red[index] * 255);
  packed[index * 3 + 1] = Math.round(green[index] * 255);
  packed[index * 3 + 2] = Math.round(blue[index] * 255);
}
await sharp(packed, { raw: { width: grainWidth, height: grainHeight, channels: 3 } })
  .resize(GRAIN_SIZE, GRAIN_SIZE, { kernel: 'lanczos3' })
  .webp({ quality: 88 })
  .toFile(GRAIN_OUTPUT);
console.log(`Wrote ${path.relative(rootDir, GRAIN_OUTPUT)} (${GRAIN_SIZE}x${GRAIN_SIZE}, mean ${STONE_GRAIN_MEAN})`);
