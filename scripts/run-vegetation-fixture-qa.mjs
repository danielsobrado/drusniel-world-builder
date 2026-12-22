import { chromium } from 'playwright';
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { captureWorldCanvas } from './lib/world-visual-canvas.mjs';
import { createBrowserErrorMonitor } from './lib/perf-browser-errors.mjs';
import { waitForPerfRunLock } from './perf-run-lock.mjs';
import { captureVisualSource } from './lib/world-visual-source.mjs';
import { openQaBrowser } from './lib/qa-browser.mjs';
import { qaBrowserLaunchOptions } from './lib/perf-environment.mjs';
import { readVegetationResponse, vegetationResponseArg, withVegetationResponse } from './lib/vegetation-response/url.mjs';
import { fixtureShotFile, maskRgb, parseFixtureShots } from './lib/vegetation-response/fixtureShots.mjs';
import { labelFixturePixels } from './lib/vegetation-response/fixturePixels.mjs';

/**
 * Captures the vegetation response occlusion/visibility fixture (plan V10): for each
 * `scene@hour`, stage the scene through `window.__worldVisualQa.loadVegetationFixture`, freeze
 * the clock, take `--repeats` identical frames and write the analytic region mask beside them.
 * Headed, hardware WebGPU: a long-run queue item (docs/queue/long-run-queue-*.md), never ad hoc.
 * Scoring across arms is done by the vegetation response live suite (fixtureLive.mjs).
 */
const root = fileURLToPath(new URL('../', import.meta.url));
const { values: args } = parseArgs({ options: {
  url: { type: 'string', default: 'http://localhost:5174' },
  out: { type: 'string', default: `docs/qa/vegetation-fixture/${new Date().toISOString().slice(0, 10)}` },
  scenes: { type: 'string', default: 'occlusion@9,occlusion@16' },
  repeats: { type: 'string', default: '3' },
  vegetationResponse: { type: 'string' },
} });
const shots = parseFixtureShots(args.scenes);
const repeats = Number(args.repeats);
if (!Number.isInteger(repeats) || repeats < 1 || repeats > 8) throw new Error('--repeats must be 1..8.');
const vegetationResponse = vegetationResponseArg(args.vegetationResponse);
const CAPTURE_CLOCK_SECONDS = 600;
const out = path.resolve(root, args.out);
await mkdir(out, { recursive: true });
await mkdir(path.join(root, 'tmp'), { recursive: true });
const viewport = { width: 1600, height: 900 };
const report = { startedAt: new Date().toISOString(), viewport, deviceScaleFactor: 1, repeats, shots: [] };
const save = () => writeFile(path.join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
const frames = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

let browser, monitor;
const release = await waitForPerfRunLock(path.join(root, 'tmp', `perf-browser-${process.platform}.lock`));
try {
  report.source = await captureVisualSource(args.url, root);
  const pageUrl = withVegetationResponse(`${args.url}/?qaVisual=1`, vegetationResponse);
  browser = await openQaBrowser(chromium, { url: pageUrl, root, page: { viewport, deviceScaleFactor: 1 },
    launch: { headless: false, ...qaBrowserLaunchOptions(), args: [
    '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default', '--force_high_performance_gpu',
    '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
    ] } });
  report.browserProfile = browser.profile;
  const page = await browser.newPage();
  monitor = createBrowserErrorMonitor(page);
  await page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 600000 });
  await page.waitForFunction(() => !!window.__worldVisualQa, null, { timeout: 600000, polling: 1000 });
  report.vegetationResponse = await readVegetationResponse(page);
  report.adapter = await page.evaluate(async () => {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance', featureLevel: 'compatibility' });
    return { vendor: adapter?.info.vendor, architecture: adapter?.info.architecture, description: adapter?.info.description,
      fallback: !!(adapter?.info.isFallbackAdapter ?? adapter?.isFallbackAdapter), backend: window.__editor.terrainView.rendererBackendStatus.mode };
  });
  if (report.adapter.backend !== 'webgpu' || report.adapter.fallback
    || /swiftshader|lavapipe|llvmpipe|warp|basic render/i.test(JSON.stringify(report.adapter))) throw new Error('Hardware WebGPU required.');
  if (!await page.evaluate(() => typeof window.__worldVisualQa.loadVegetationFixture === 'function')) {
    throw new Error('This server has no vegetation fixture scene (window.__worldVisualQa.loadVegetationFixture).');
  }
  for (const shot of shots) {
    const result = { key: shot.key, scene: shot.scene, hour: shot.hour, passed: false, images: [] };
    report.shots.push(result);
    console.log(`Capture fixture ${shot.key}`);
    try {
      await page.evaluate(({ scene, hour }) => window.__worldVisualQa.loadVegetationFixture({ scene, hour }), shot);
      await page.evaluate(seconds => {
        const qa = window.__worldVisualQa;
        qa.setCaptureUi(true);
        qa.setAvatarVisible(false);
        return qa.replayVisualTime ? qa.replayVisualTime(seconds) : qa.setVegetationLabTime(seconds);
      }, CAPTURE_CLOCK_SECONDS);
      await page.waitForTimeout(1500);
      result.description = await page.evaluate(() => window.__worldVisualQa.vegetationFixtureState());
      result.clock = await page.evaluate(() => window.__worldVisualQa.diagnostics().clock);
      if (!Number.isFinite(result.clock?.hour) || Math.abs(result.clock.hour - shot.hour) > 0.01) {
        throw new Error(`Expected capture hour ${shot.hour}, got ${result.clock?.hour}`);
      }
      const base = fixtureShotFile(shot.key);
      for (let repeat = 1; repeat <= repeats; repeat++) {
        const file = path.join(out, `${base}-r${repeat}.png`);
        await captureWorldCanvas(page, file);
        result.images.push(path.relative(out, file).split(path.sep).join('/'));
        await frames(page);
      }
      const { width, height } = await sharp(path.join(out, result.images[0])).metadata();
      const { sun, camera } = result.description;
      const { labels, counts } = labelFixturePixels({ width, height, camera, sun, scene: shot.scene });
      const mask = path.join(out, `${base}-mask.png`);
      await sharp(Buffer.from(maskRgb(labels)), { raw: { width, height, channels: 3 } }).png().toFile(mask);
      Object.assign(result, { mask: path.relative(out, mask).split(path.sep).join('/'), regionCounts: counts, passed: true });
    } catch (error) {
      result.failure = error.message;
      console.error(`  ${shot.key} failed: ${error.message}`);
    }
    await save();
  }
} finally {
  report.pageErrors = monitor?.snapshot() ?? null;
  report.finishedAt = new Date().toISOString();
  report.passed = report.shots.length === shots.length && report.shots.every(shot => shot.passed);
  await save();
  try { await browser?.close(); } finally { release(); }
}
process.exitCode = report.passed ? 0 : 1;
