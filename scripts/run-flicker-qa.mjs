#!/usr/bin/env node
/**
 * Looks for z-fighting, shimmer and popping in every scene, or in chosen ones, and writes a page with pictures of each.
 * Needs the app serving (`npm run dev`). Guide: docs/guides/qa/flicker-qa-2027-01-01.md
 *   npm run qa:flicker [-- --only "town-*,showcase-deep-workings.*"] [--out tmp/flicker/mine] [--resume] [--list]
 *   npm run qa:flicker -- --self-test            the tool's own test stage; --software-gpu --size 640x360 where there is no GPU
 *   npm run qa:flicker -- --quick                fewer frames, for a first look or a software GPU
 *   npm run qa:flicker -- --plant zFighting      a fault made on purpose, in the game's own scenes
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import yaml from 'js-yaml';
import { chromium } from 'playwright';
import { createBrowserErrorMonitor } from './lib/perf-browser-errors.mjs';
import { PERF_CHROMIUM_GPU_ARGS, qaBrowserLaunchOptions } from './lib/perf-environment.mjs';
import { openScenePage, scenePages, sceneQuery, TAKE_SCENE } from './lib/qa-scene-stage.mjs';
import { openRunCheckpoint } from './lib/run-checkpoint.mjs';
import { installFrameClock } from './lib/flicker/frame-clock.mjs';
import { inspectScene } from './lib/flicker/inspect-scene.mjs';
import { writeReport } from './lib/flicker/flicker-report.mjs';
import { chooseScenes, flickerScenes } from './lib/flicker/flicker-scenes.mjs';
import { installGameView, plantInView } from './lib/flicker/flicker-view.mjs';

const { values: args } = parseArgs({ options: {
  url: { type: 'string', default: 'http://localhost:5173/' }, only: { type: 'string' }, out: { type: 'string', default: 'tmp/flicker/latest' },
  plant: { type: 'string' }, resume: { type: 'boolean' }, list: { type: 'boolean' }, size: { type: 'string' }, quick: { type: 'boolean' }, 'self-test': { type: 'boolean' }, 'software-gpu': { type: 'boolean' },
} });
const read = (file) => yaml.load(readFileSync(file, 'utf8'));
const config = read('config/qa/flicker.yaml'), poses = read('config/qa/location-light.yaml').sites;
if (args.quick) config.capture = { ...config.capture, ...config.quick };
const plants = args.plant?.split(',') ?? [];
const all = args['self-test']
  ? Object.entries(config.selfTest).map(([id, expected]) => ({ id, kind: 'stage', expected }))
  : flickerScenes({ screenshots: read('config/screenshots.yaml'), locations: read('config/instanced-locations.yaml').instancedLocations.sites, poses, buildings: config.buildings });
const scenes = chooseScenes(all, args.only);
if (args.list) { console.log(scenes.map(({ id }) => id).join('\n')); process.exit(); }

const git = (...words) => execFileSync('git', words, { encoding: 'utf8' }).trim();
const commit = `${git('rev-parse', '--short=9', 'HEAD')}${git('status', '--porcelain', '--', 'src', 'config', 'public', 'package.json') ? ' with changes not yet committed' : ''}`;
const out = path.resolve(args.out), [width, height] = args.size?.split('x').map(Number) ?? config.size;
mkdirSync(out, { recursive: true });
const done = openRunCheckpoint(path.join(out, 'checkpoint.json'), { commit, config, plants, size: [width, height] }, { resume: args.resume });
const report = { commit, adapter: 'unknown GPU', scenes: [] };

/** After every scene, so that a run stopped halfway leaves its page. */
async function publish() {
  report.scenes = scenes.map(({ id }) => done.get(id)).filter(Boolean);
  report.adapter = report.scenes.find(({ adapter }) => adapter)?.adapter ?? report.adapter;
  report.finishedAt = new Date().toISOString();
  await writeReport(out, report);
}

/** The tool's own stage: a page for each scene, the fault planted in it. */
async function openStage(page) {
  await page.goto(new URL('/scripts/fixtures/flicker-stage.html', args.url).href);
  await page.waitForFunction(() => window.__flickerStageReady, null, { timeout: config.timeouts.loadMs });
  return { name: 'test stage', real: true };
}

async function openGame(page, { site }) {
  const adapter = await openScenePage(page, { url: args.url, query: sceneQuery({ site }, config.query), site, loadMs: config.timeouts.loadMs });
  await page.evaluate(() => { window.__worldVisualQa.setCaptureUi(true); window.__worldVisualQa.setAvatarVisible(false); });
  await page.evaluate(installGameView);
  return adapter;
}

/** A browser for each group: one that lost its GPU takes only its own scenes with it. */
const launch = () => chromium.launch({ headless: true, channel: 'chromium', ...qaBrowserLaunchOptions(), args: [...(args['software-gpu'] ? config.softwareGpuArgs : PERF_CHROMIUM_GPU_ARGS)] });
// Playwright closes its browsers on this signal but lets the run go on to the next scene.
process.once('SIGTERM', () => process.exit(143));
const groups = args['self-test'] ? scenes.map((scene) => [scene]) : scenePages(scenes);
try {
  for (const group of groups) {
    const waiting = group.filter(({ id }) => done.get(id)?.error !== undefined || !done.get(id));
    if (!waiting.length) continue;
    const browser = await launch(), page = await browser.newPage({ viewport: { width, height } }), errors = createBrowserErrorMonitor(page);
    page.setDefaultTimeout(config.timeouts.frameMs);
    await page.addInitScript(installFrameClock);
    let blocked = null;
    try {
      const adapter = await (args['self-test'] ? openStage(page) : openGame(page, group[0]));
      if (!adapter.real && !args['software-gpu']) blocked = 'Hardware WebGPU required, or --software-gpu';
      report.adapter = adapter.name;
    } catch (error) { blocked = error.message.split('\n')[0]; }
    for (const scene of waiting) {
      const started = Date.now(), result = { id: scene.id, adapter: report.adapter };
      try {
        if (blocked) throw new Error(blocked);
        if (scene.kind !== 'stage') result.stand = await TAKE_SCENE[scene.kind](page, scene, { poses, settleMs: config.timeouts.settleMs });
        const planted = scene.expected ?? plants;
        if (planted.length) await page.evaluate(plantInView, planted);
        Object.assign(result, await inspectScene(page, scene.id, { config, out }));
      } catch (error) { result.error = error.message.split('\n')[0]; }
      result.pageErrors = errors.snapshot().count;
      result.seconds = Math.round((Date.now() - started) / 1000);
      done.put(scene.id, result);
      await publish();
      const tally = Object.entries(Object.groupBy(result.faults ?? [], ({ kind }) => kind)).map(([kind, list]) => `${kind} ${list.length}`).join(', ');
      console.log(result.error ? `FAILED ${scene.id}: ${result.error}` : `${scene.id}: ${tally || 'clean'}`);
    }
    await browser.close();
  }
} finally {
  await publish();
  console.log(`Report: ${path.join(out, 'index.html')}`);
}

const failed = report.scenes.filter(({ error }) => error);
const wrong = args['self-test'] ? scenes.filter(({ id, expected }) => {
  const found = new Set(done.get(id)?.faults?.map(({ kind }) => kind));
  return found.size !== expected.length || expected.some((kind) => !found.has(kind));
}) : [];
if (wrong.length) console.error(`Self-test failed: ${wrong.map(({ id }) => id).join(', ')}`);
if (failed.length || wrong.length) process.exitCode = 1;
