#!/usr/bin/env node
/**
 * Makes the living-bark set settlements dress grown buildings in, from a bark scan already packed for the
 * trees (scripts/build-bark-scans.mjs; Poly Haven, CC0): colour lifted to a neutral mean the form's own
 * colours tint, normal, and occlusion read from the scan's height.
 *
 * Usage: npm run build:settlement-bark
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { SETTLEMENT_SURFACE_SETS, surfaceSetFiles } from '../src/editor/world/settlements/surfaces/SettlementDressing.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scans = path.join(rootDir, 'public/assets/textures/bark/scans');
const outDir = path.join(rootDir, 'public/assets/textures/settlement');
const toByte = (value) => Math.round(Math.min(1, Math.max(0, value)) * 255);
const pixels = (file) => sharp(path.join(scans, file)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

async function build(name, { scan, neutralMean, hue, contrast }) {
  const { data: albedo, info } = await pixels(`${scan}-albedo-height.png`);
  const { data: relief } = await pixels(`${scan}-normal-roughness.png`);
  const count = info.width * info.height;
  const [color, normal, arm] = [0, 0, 0].map(() => Buffer.alloc(count * 3));
  let mean = 0;
  for (let index = 0; index < count * 4; index += 4) mean += (albedo[index] + albedo[index + 1] + albedo[index + 2]) / 3 / count;
  for (let index = 0; index < count; index += 1) {
    const from = index * 4, to = index * 3;
    const luma = (albedo[from] + albedo[from + 1] + albedo[from + 2]) / 3;
    for (let channel = 0; channel < 3; channel += 1) {
      const tone = luma + (albedo[from + channel] - luma) * hue;
      color[to + channel] = toByte((neutralMean + (tone - mean) * neutralMean / mean * contrast) / 255);
    }
    const [x, y] = [relief[from] / 127.5 - 1, relief[from + 1] / 127.5 - 1];
    normal[to] = relief[from];
    normal[to + 1] = relief[from + 1];
    normal[to + 2] = toByte(Math.sqrt(Math.max(0, 1 - x * x - y * y)) * 0.5 + 0.5);
    arm[to] = toByte(0.45 + 0.55 * relief[from + 3] / 255);
    arm[to + 1] = relief[from + 2];
  }
  const files = surfaceSetFiles(name), raw = { width: info.width, height: info.height, channels: 3 };
  for (const [map, data] of Object.entries({ color, normal, arm })) {
    await sharp(data, { raw }).webp(map === 'color' ? { quality: 88 } : { quality: 92, smartSubsample: false }).toFile(path.join(outDir, files[map]));
    console.log(`${files[map]}  ←  ${scan} bark scan`);
  }
}

for (const [name, set] of Object.entries(SETTLEMENT_SURFACE_SETS)) if (set.scan) await build(name, set);
