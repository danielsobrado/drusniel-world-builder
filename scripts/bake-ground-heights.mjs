// node scripts/bake-ground-heights.mjs
// Rewrites public/assets/ground/layers/heights.webp, the relief of the ground scans that have one
// (terrainGroundLayers.js): red the path's dirt, from its own pebbles; green the rock face, integrated from its normals.
import path from 'node:path';
import sharp from 'sharp';

const SIZE = 1024;
const ASSETS = 'public/assets';
const DIRT = 'ground/path/ground_0109_color_roughness_1k.webp';
const ROCK_NORMAL = 'textures/locations/basalt-normal.webp';
const OUT = 'ground/layers/heights.webp';
/** Texels: the rounding of a pebble and of the soil, and the width past which a tone is the scan's lighting. */
const PEBBLE_GRAIN = 2.2;
const SOIL_GRAIN = 7;
const DIRT_REACH = 48;
/** Saturation of a pebble and of the earth round it. */
const PEBBLE_HUE = [0.3, 0.16];
/** How high a pebble stands against the soil's own swell. */
const PEBBLE_LIFT = 0.35;
/** Shares of texels let go flat at the bottom and the top. */
const TAILS = [0.002, 0.998];
const LUMA = [0.2126, 0.7152, 0.0722];

const read = async (file) => (await sharp(path.join(ASSETS, file)).removeAlpha().resize(SIZE, SIZE).raw().toBuffer());

/** In place, radix 2, over one line of `stride`-spaced samples. */
function fftLine(re, im, start, stride, inverse) {
  for (let i = 1, j = 0; i < SIZE; i += 1) {
    let bit = SIZE >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) for (const part of [re, im]) {
      const a = start + i * stride, b = start + j * stride;
      [part[a], part[b]] = [part[b], part[a]];
    }
  }
  for (let length = 2; length <= SIZE; length <<= 1) {
    const step = (inverse ? 2 : -2) * Math.PI / length;
    for (let k = 0; k < length / 2; k += 1) {
      const c = Math.cos(step * k), s = Math.sin(step * k);
      for (let i = k; i < SIZE; i += length) {
        const a = start + i * stride, b = a + (length / 2) * stride;
        const x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
        re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
      }
    }
  }
}

function fft2(re, im, inverse = false) {
  for (let i = 0; i < SIZE; i += 1) fftLine(re, im, i * SIZE, 1, inverse);
  for (let i = 0; i < SIZE; i += 1) fftLine(re, im, i, SIZE, inverse);
  if (inverse) for (const part of [re, im]) for (let i = 0; i < part.length; i += 1) part[i] /= SIZE * SIZE;
}

const wave = (index) => (index < SIZE / 2 ? index : index - SIZE) * 2 * Math.PI / SIZE;

/** Multiplies the spectrum by a real weight of the wave number. */
function filter(field, weight) {
  const re = Float64Array.from(field), im = new Float64Array(re.length);
  fft2(re, im);
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) {
    const w = weight(wave(x) ** 2 + wave(y) ** 2);
    re[y * SIZE + x] *= w; im[y * SIZE + x] *= w;
  }
  fft2(re, im, true);
  return re;
}

/** The tiling height whose slopes fit an OpenGL normal map best (Frankot and Chellappa). */
function heightFromNormals(data) {
  const count = SIZE * SIZE, pr = new Float64Array(count), pi = new Float64Array(count), qr = new Float64Array(count), qi = new Float64Array(count);
  for (let i = 0; i < count; i += 1) {
    const [x, y, z] = [0, 1, 2].map((c) => data[i * 3 + c] / 127.5 - 1), up = Math.max(0.2, z);
    pr[i] = -x / up; qr[i] = y / up;
  }
  fft2(pr, pi); fft2(qr, qi);
  const re = new Float64Array(count), im = new Float64Array(count);
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) {
    const i = y * SIZE + x, u = wave(x), v = wave(y), square = u * u + v * v;
    if (square === 0) continue;
    re[i] = (u * pi[i] + v * qi[i]) / square; im[i] = -(u * pr[i] + v * qr[i]) / square;
  }
  fft2(re, im, true);
  return re;
}

/** Grey pebbles, bright against the yellow earth, over a soil that only swells with its tone. */
function dirtHeight(data) {
  const pebbles = new Float64Array(SIZE * SIZE), soil = new Float64Array(SIZE * SIZE), [earth, stone] = PEBBLE_HUE;
  for (let i = 0; i < soil.length; i += 1) {
    const rgb = [0, 1, 2].map((c) => data[i * 3 + c] / 255), most = Math.max(...rgb);
    soil[i] = rgb.reduce((sum, v, c) => sum + v * LUMA[c], 0);
    const hue = (most - Math.min(...rgb)) / Math.max(0.05, most);
    pebbles[i] = Math.min(1, Math.max(0, (earth - hue) / (earth - stone))) * soil[i];
  }
  const gauss = (sigma, square) => Math.exp(-square * sigma * sigma / 2);
  const round = filter(pebbles, (square) => gauss(PEBBLE_GRAIN, square) - gauss(DIRT_REACH, square));
  const swell = filter(soil, (square) => gauss(SOIL_GRAIN, square) - gauss(DIRT_REACH, square));
  return swell.map((value, i) => value + PEBBLE_LIFT * round[i]);
}

function toBytes(field) {
  const sorted = Float64Array.from(field).sort(), [low, high] = TAILS.map((share) => sorted[Math.floor(share * (sorted.length - 1))]);
  return Uint8Array.from(field, (value) => Math.round(255 * Math.min(1, Math.max(0, (value - low) / (high - low)))));
}

const layers = [toBytes(dirtHeight(await read(DIRT))), toBytes(heightFromNormals(await read(ROCK_NORMAL)))];
const out = Buffer.alloc(SIZE * SIZE * 3);
for (let i = 0; i < SIZE * SIZE; i += 1) layers.forEach((layer, c) => { out[i * 3 + c] = layer[i]; });
await sharp(out, { raw: { width: SIZE, height: SIZE, channels: 3 } }).webp({ quality: 92, smartSubsample: true }).toFile(path.join(ASSETS, OUT));
