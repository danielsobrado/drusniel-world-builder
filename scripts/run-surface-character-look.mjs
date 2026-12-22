import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { prepareVisualPose } from './lib/world-visual-prepare-pose.mjs';
import { captureWorldCanvas } from './lib/world-visual-canvas.mjs';
import { createBrowserErrorMonitor } from './lib/perf-browser-errors.mjs';
import { qaBrowserLaunchOptions } from './lib/perf-environment.mjs';
import { openQaBrowser } from './lib/qa-browser.mjs';
import { waitForPerfRunLock } from './perf-run-lock.mjs';
import { findHousePoses, findPlantPoses, findTownStreet } from './lib/surface-character-poses.mjs';

/**
 * Close-ups of a trunk, its neighbours, understory, a wall, a roof and a street, for the surface
 * character look loop (long-run queue, item 77). The first run finds the poses and saves them;
 * later runs replay them, so rounds differ only by the change. Headed: needs the PC free.
 */
const root = fileURLToPath(new URL('../', import.meta.url));
const { values: args } = parseArgs({ options: {
  url: { type: 'string', default: 'http://127.0.0.1:5271' },
  out: { type: 'string', default: 'tmp/surface-character/round-0' },
  poses: { type: 'string', default: 'tmp/surface-character/poses.json' },
  only: { type: 'string' },
  query: { type: 'string' },
} });
const DECIDUOUS = 6;
const LIGHT = Object.freeze({ hour: 12, weather: 'off' });
const CAPTURE_CLOCK_SECONDS = 20;
const only = args.only?.split(',');
const wanted = (id) => !only || only.includes(id);
const out = path.resolve(root, args.out), posesFile = path.resolve(root, args.poses);
await mkdir(out, { recursive: true });
const saved = await readFile(posesFile, 'utf8').then(JSON.parse, (error) => { if (error.code === 'ENOENT') return {}; throw error; });
const report = { url: args.url, startedAt: new Date().toISOString(), shots: [] };

async function shoot(page, id, pose) {
  await page.evaluate((light) => window.__worldVisualQa.setLighting(light), LIGHT);
  await prepareVisualPose(page, pose, { timeoutMs: 300000 });
  await page.evaluate((light) => window.__worldVisualQa.setLighting(light), LIGHT);
  await page.evaluate(async (seconds) => {
    const qa = window.__worldVisualQa;
    await qa.settleLighting();
    qa.resetWeatherState?.();
    qa.setCaptureUi(true);
    qa.setAvatarVisible(false);
    await qa.replayVisualTime(seconds);
  }, CAPTURE_CLOCK_SECONDS);
  await page.waitForTimeout(1500);
  await captureWorldCanvas(page, path.join(out, `${id}.png`));
  report.shots.push({ id, pose, camera: await page.evaluate(() => window.__worldVisualQa.diagnostics().camera) });
  console.log(`captured ${id}`);
}

async function forest(page) {
  if (!saved.plants) {
    const fixture = JSON.parse(await readFile(path.join(root, 'scripts/fixtures/environment-look-shots.json'), 'utf8'));
    const start = fixture.poses.find(({ id }) => id === 'core-deciduous');
    await prepareVisualPose(page, start, { timeoutMs: 300000 });
    const canopy = await page.evaluate((pose) => window.__worldVisualQa.findCanopyPose(pose), start);
    const pose = { ...start, ...canopy };
    await prepareVisualPose(page, pose, { timeoutMs: 300000 });
    saved.plants = await page.evaluate(findPlantPoses, { x: pose.x, z: pose.z, yaw: pose.yaw });
  }
  for (const [id, pose] of Object.entries(saved.plants)) if (wanted(id)) await shoot(page, id, pose);
}

async function town(page) {
  await page.evaluate(() => window.__worldVisualQa.loadWorld('ilondar'));
  if (!saved.houses) {
    const street = await page.evaluate(findTownStreet, { tileId: DECIDUOUS });
    console.log(`town: burg ${street.burgId}`);
    await prepareVisualPose(page, { ...street, mode: 'player', heightAboveGround: 1.7, pitch: 0 }, { timeoutMs: 300000 });
    saved.houses = await page.evaluate(findHousePoses, street);
  }
  for (const [id, pose] of Object.entries(saved.houses)) if (wanted(id)) await shoot(page, id, pose);
}

const release = await waitForPerfRunLock(path.join(root, 'tmp', `perf-browser-${process.platform}.lock`));
let browser, monitor;
try {
  // `--query vegetationResponse=off`: the same poses with a URL switch, for an A/B.
  const url = `${args.url}/?qaVisual=1${args.query ? `&${args.query}` : ''}`;
  browser = await openQaBrowser(chromium, { url, root, warm: true, page: { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 },
    launch: { headless: false, ...qaBrowserLaunchOptions(), args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default',
      '--force_high_performance_gpu', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding'] } });
  const page = await browser.newPage();
  monitor = createBrowserErrorMonitor(page);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 600000 });
  await page.waitForFunction(() => Boolean(window.__worldVisualQa), null, { timeout: 600000, polling: 1000 });
  const plants = ['trunk', 'trunks', 'understory'], houses = ['wall', 'roof', 'street'];
  if (plants.some(wanted)) await forest(page);
  if (houses.some(wanted)) await town(page);
} catch (error) {
  report.failure = error.stack;
  process.exitCode = 1;
  console.error(error);
} finally {
  report.errors = monitor?.snapshot() ?? null;
  await writeFile(posesFile, `${JSON.stringify(saved, null, 2)}\n`);
  await writeFile(path.join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  await browser?.close();
  release();
}
