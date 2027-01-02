#!/usr/bin/env node
/**
 * The reference pictures of this version: screenshots/<minor version>/<scene>.jpg, each with a <scene>.md that says how to
 * take it again. Scenes are the rows of config/screenshots.yaml. Needs the app serving (`npm run dev`) and hardware WebGPU.
 *   npm run screenshots [-- --only town-day,ice-vault] [--url http://localhost:5173/]
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import yaml from 'js-yaml';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { PERF_CHROMIUM_GPU_ARGS, qaBrowserLaunchOptions } from './lib/perf-environment.mjs';
import { openScenePage, sceneKind, scenePages, sceneQuery, TAKE_SCENE } from './lib/qa-scene-stage.mjs';
import { guideOf, versionFolder } from './lib/reference-screenshots.mjs';

/** Nothing but the view belongs in the picture. */
const HIDE_INTERFACE = 'body *:not(canvas):not(:has(canvas)), [class*=minimap], [class*=minimap] * { visibility: hidden !important; }';
const { values: args } = parseArgs({ options: { url: { type: 'string', default: 'http://localhost:5173/' }, only: { type: 'string' } } });
const table = yaml.load(readFileSync('config/screenshots.yaml', 'utf8'));
const poses = yaml.load(readFileSync('config/qa/location-light.yaml', 'utf8')).sites;
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const out = `screenshots/${versionFolder(version)}`, [width, height] = table.size;
const wanted = args.only?.split(',') ?? Object.keys(table.scenes);
const git = (...words) => execFileSync('git', words, { encoding: 'utf8' }).trim();
const commit = `${git('rev-parse', '--short=9', 'HEAD')}${git('status', '--porcelain', '--', 'src', 'config', 'public', 'package.json') ? ' with changes not yet committed' : ''}`;
const scenes = wanted.map((id) => {
  if (!table.scenes[id]) throw new Error(`No scene "${id}" in config/screenshots.yaml`);
  const scene = { id, ...table.defaults, ...table.scenes[id] };
  return { ...scene, kind: sceneKind(scene) };
});

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: 'chromium', ...qaBrowserLaunchOptions(), args: [...PERF_CHROMIUM_GPU_ARGS] });
const failed = [];
try {
  for (const group of scenePages(scenes)) {
    const [{ kind, site }] = group, page = await browser.newPage({ viewport: { width, height } });
    const query = sceneQuery({ site }), adapter = await openScenePage(page, { url: args.url, query, site });
    if (!adapter.real) throw new Error('Hardware WebGPU required');
    for (const scene of group) {
      try {
        const camera = await TAKE_SCENE[kind](page, scene, { poses });
        await page.evaluate(() => { window.__worldVisualQa.setCaptureUi(true); window.__worldVisualQa.setAvatarVisible(false); });
        await page.waitForTimeout(3000);
        await sharp(await page.screenshot({ style: HIDE_INTERFACE })).jpeg({ quality: table.quality }).toFile(`${out}/${scene.id}.jpg`);
        writeFileSync(`${out}/${scene.id}.md`, guideOf({ scene, camera, version, commit, size: table.size, adapter: adapter.name, query: `?${query}` }));
        console.log('took', scene.id);
      } catch (error) { failed.push(scene.id); console.error('FAILED', scene.id, error.message.split('\n')[0]); }
    }
    await page.close();
  }
} finally { await browser.close(); }
if (failed.length) { console.error(`${failed.length} of ${scenes.length} failed: ${failed.join(', ')}`); process.exitCode = 1; }
