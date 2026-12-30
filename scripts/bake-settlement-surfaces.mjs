#!/usr/bin/env node
/**
 * Bakes the settlement surfaces that come from Procedural Texture Lab presets (`surface` rows of SettlementDressing.js) to
 * picture files beside the photographed ones, with a manifest that tells stale files (test/settlement-surface-files.test.js).
 *
 * Usage: npm run bake:settlement-surfaces [-- --only brick-english,roof-shingle] [-- --check]
 * `--check` bakes again, writes nothing and fails if a byte differs. It runs on software WebGPU, so it needs no graphics card.
 * Set CHROME_BIN to use a Chromium other than Playwright's own.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { surfaceSetFiles } from '../src/editor/world/settlements/surfaces/SettlementDressing.js';
import {
  SURFACE_ENCODING, SURFACE_FILES_DIRECTORY, SURFACE_MANIFEST, bakedSets, sha256, surfaceSetBakeRecipe, surfaceSetKey,
} from './lib/settlement-surface-key.mjs';
import { halved, pictureRows } from './lib/settlement-surface-pixels.mjs';
import { withSurfaceBaker } from './lib/surface-bake-browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { values: { only, check } } = parseArgs({ options: { only: { type: 'string' }, check: { type: 'boolean', default: false } } });
const names = only?.split(',');
const unknown = names?.filter((name) => !bakedSets().some(([known]) => known === name)) ?? [];
if (unknown.length) throw new Error(`No baked set is called ${unknown.join(', ')}.`);

const manifestPath = path.join(root, SURFACE_MANIFEST);
const before = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
if (check && !fs.existsSync(manifestPath)) throw new Error('Nothing is baked yet: run npm run bake:settlement-surfaces first.');

async function encode(maps, size) {
  const pictures = {};
  for (const [map, { halved: small, webp }] of Object.entries(SURFACE_ENCODING)) {
    const rows = pictureRows(maps[map], size), side = small ? size / 2 : size;
    pictures[map] = await sharp(small ? halved(rows, size) : rows, { raw: { width: side, height: side, channels: 3 } }).webp(webp).toBuffer();
  }
  return pictures;
}

const baked = {}, different = [];
let bytes = 0;
await withSurfaceBaker(async (bake) => {
  for (const [name, set] of bakedSets()) {
    if (names && !names.includes(name)) continue;
    const started = performance.now(), { seed, tileMetres, shape, weather } = surfaceSetBakeRecipe(set);
    const pictures = await encode(await bake({ surface: set.surface, seed, tileMetres, shape, weather }, set.size), set.size);
    const files = Object.fromEntries(Object.entries(pictures).map(([map, data]) => [map, sha256(data)]));
    baked[name] = { key: surfaceSetKey(set), files };
    const total = Object.values(pictures).reduce((sum, { length }) => sum + length, 0);
    bytes += total;
    for (const [map, file] of Object.entries(surfaceSetFiles(name))) {
      if (!check) fs.writeFileSync(path.join(root, SURFACE_FILES_DIRECTORY, file), pictures[map]);
      else if (before[name]?.files[map] !== files[map]) different.push(file);
    }
    console.log(`${name}: ${(total / 1000).toFixed(0)} kB, ${((performance.now() - started) / 1000).toFixed(1)} s`);
  }
});
console.log(`together: ${(bytes / 1e6).toFixed(2)} MB`);

if (different.length) {
  console.error(`Different from the committed files: ${different.join(', ')}`);
  process.exitCode = 1;
} else if (!check) {
  // In the table's order, and without sets that it no longer has.
  const merged = Object.fromEntries(bakedSets().map(([name]) => [name, baked[name] ?? before[name]]).filter(([, entry]) => entry));
  fs.writeFileSync(manifestPath, `${JSON.stringify(merged, null, 2)}\n`);
}
