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
import { PERF_CHROMIUM_GPU_ARGS } from './lib/perf-environment.mjs';
import { townRoomPoses, townStreetPose } from './lib/town-poses.mjs';
import { guideOf, sceneKind, versionFolder } from './lib/reference-screenshots.mjs';

/** Nothing but the view belongs in the picture. */
const HIDE_INTERFACE = 'body *:not(canvas):not(:has(canvas)) { visibility: hidden !important; }';
const LOAD_MS = 300_000, SETTLE_MS = 300_000, CLOCK_SECONDS = 600;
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
/** Puts the page before a scene, and says in one line of script how to stand there again. */
const TAKE = {
  async world(page, { world, at, burg, along, yaw, hour, weather, mode, heightAboveGround, pitch, fov }) {
    if (world === 'ilondar') await page.evaluate(async () => { const qa = window.__worldVisualQa; if (qa.world !== 'ilondar') await qa.loadWorld('ilondar'); });
    const place = at ? { x: at[0], z: at[1], yaw } : await page.evaluate(townStreetPose, { burgId: burg, along });
    const pose = { world, mode, ...place, heightAboveGround, pitch, fov, hour, weather };
    await page.evaluate(async ({ pose, settle, clock }) => {
      const qa = window.__worldVisualQa;
      // A flying camera needs the ground under it settled first.
      if (pose.mode === 'fly') { await qa.goTo({ ...pose, mode: 'player', heightAboveGround: 1.7 }); await qa.settle({ timeoutMs: settle }); }
      await qa.goTo(pose);
      await qa.settle({ timeoutMs: settle });
      await qa.settleLighting();
      if (pose.weather !== 'off') await qa.warmWeather(8);
      await qa.replayVisualTime(clock);
    }, { pose, settle: SETTLE_MS, clock: CLOCK_SECONDS });
    return `await __worldVisualQa.goTo(${JSON.stringify(pose)})`;
  },
  async site(page, { site, pose, hour, weather }) {
    const [x, y, z, yaw, pitch] = poses[site]?.[pose] ?? [];
    if (x === undefined) throw new Error(`No pose "${pose}" of ${site} in config/qa/location-light.yaml`);
    const camera = { x, y, z, yaw, pitch };
    await page.evaluate(({ light, camera }) => { window.__worldVisualQa.setLighting(light); window.__editor.playerController.placeAt(camera); }, { light: { hour, weather }, camera });
    return `__worldVisualQa.setLighting(${JSON.stringify({ hour, weather })}); __editor.playerController.placeAt(${JSON.stringify(camera)})`;
  },
  async room(page, { burg, room, pose, hour, weather }) {
    const { settlementId, rooms: [{ poses: cameras }] } = await page.evaluate(townRoomPoses, { burgId: burg, wanted: [`${room}`] });
    await page.evaluate((street) => window.__worldVisualQa.cut(street), cameras.street);
    await page.waitForFunction((id) => { const town = window.__editor.terrainView.settlementView?.sites.get(id); return town?.pavingReady && town.roomIndex; }, settlementId, { timeout: 90_000, polling: 100 });
    await page.evaluate((door) => window.__worldVisualQa.cut(door), cameras.threshold);
    await page.waitForFunction((index) => { const s = window.__worldVisualQa.interiorConstructionStatus(); return s.phase === 'visible' && s.buildingIndex === index; }, room, { timeout: 30_000, polling: 100 });
    await page.evaluate(async ({ light, camera }) => { await window.__worldVisualQa.setLighting(light); await window.__worldVisualQa.cut(camera); }, { light: { hour, weather }, camera: cameras[pose] });
    return `await __worldVisualQa.loadStillmeadow(${burg}); await __worldVisualQa.setLighting(${JSON.stringify({ hour, weather })}); await __worldVisualQa.cut(${JSON.stringify(cameras[pose])})`;
  },
};

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: [...PERF_CHROMIUM_GPU_ARGS] });
const failed = [];

/** One page for each world or place, so that nothing of the last one is left in the picture. */
const pages = Map.groupBy(scenes, ({ kind, world, site, burg }) => [kind, kind === 'world' ? world : site ?? burg].join(' '));
try {
  for (const group of pages.values()) {
    const [{ kind, site }] = group, page = await browser.newPage({ viewport: { width, height } });
    const query = new URLSearchParams({ qaVisual: '1', interiorGI: 'nearby', ...(site && { location: site }) });
    await page.goto(`${args.url}?${query}`, { waitUntil: 'commit' });
    await page.waitForFunction((site) => window.__worldVisualQa && window.__editor?.terrainView?.renderer
      && (!site || (window.__editor.locations.state === 'inside' && document.querySelector('.loading-overlay')?.hidden !== false)), site, { timeout: LOAD_MS, polling: 250 });
    const adapter = await page.evaluate(() => {
      const { backend } = window.__editor.terrainView.renderer, info = backend.device?.adapterInfo;
      return { name: [info?.vendor, info?.architecture].filter(Boolean).join(' '), real: backend.isWebGPUBackend === true && !info?.isFallbackAdapter };
    });
    if (!adapter.real) throw new Error('Hardware WebGPU required');
    for (const scene of group) {
      try {
        const camera = await TAKE[kind](page, scene);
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
