#!/usr/bin/env node
// Mountain Lab CLI (M0): bakes the 16 x 16 km experimental mountain region for
// one or all geological profiles, prints morphology metrics, and writes a
// shaded-relief PGM preview + JSON summary under tmp/mountain-lab/.
// Usage: node scripts/mountain-lab-bake.mjs [alpine|ancient|forested|desert|glaciated|volcanic|all]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import {
  MOUNTAIN_PROFILE_NAMES,
  resolveMountainProfiles,
} from '../src/editor/world/mountains/MountainProfiles.js';
import {
  bakeMountainLabRegion,
  summarizeMountainMorphology,
} from '../src/editor/world/mountains/AlpineRegionLabPreset.js';

function renderHillshadePgm(region) {
  const { width, height, elevation, spacingMeters } = region;
  const pixels = new Uint8Array(width * height);
  // NW sun at 35 deg altitude for crisp ridge/valley silhouette reading.
  const lx = -0.57;
  const ly = 0.57;
  const lz = -0.59;
  const inv2d = 1 / (2 * spacingMeters);
  for (let z = 0; z < height; z += 1) {
    const zm = Math.max(0, z - 1);
    const zp = Math.min(height - 1, z + 1);
    for (let x = 0; x < width; x += 1) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(width - 1, x + 1);
      const gx = (elevation[z * width + xp] - elevation[z * width + xm]) * inv2d;
      const gz = (elevation[zp * width + x] - elevation[zm * width + x]) * inv2d;
      const invLen = 1 / Math.hypot(-gx, 1, -gz);
      const ndotl = Math.max(0, (-gx * lx + ly - gz * lz) * invLen);
      pixels[z * width + x] = Math.round(Math.min(1, 0.15 + ndotl * 0.85) * 255);
    }
  }
  const header = Buffer.from(`P5\n${width} ${height}\n255\n`, 'ascii');
  return Buffer.concat([header, Buffer.from(pixels)]);
}

const rawCatalog = parse(readFileSync('config/mountain-profiles.yaml', 'utf8'));
const catalog = resolveMountainProfiles(rawCatalog);
const arg = process.argv[2] ?? 'alpine';
const names = arg === 'all' ? MOUNTAIN_PROFILE_NAMES : [arg];

const outDir = path.join('tmp', 'mountain-lab');
mkdirSync(outDir, { recursive: true });

const results = [];
for (const profileName of names) {
  const t0 = performance.now();
  const region = bakeMountainLabRegion({ profileCatalog: catalog, profileName });
  const bakeMs = Math.round(performance.now() - t0);
  const summary = { ...summarizeMountainMorphology(region), bakeMs };
  results.push(summary);
  writeFileSync(path.join(outDir, `${profileName}-hillshade.pgm`), renderHillshadePgm(region));
  writeFileSync(path.join(outDir, `${profileName}-metrics.json`), JSON.stringify(summary, null, 2));
}

console.log(JSON.stringify(results.length === 1 ? results[0] : results, null, 2));
