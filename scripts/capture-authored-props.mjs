/**
 * Screenshots of every scene the authored (Sketchfab) props stand in: the
 * furnished rooms, a woodpile street, a farmyard and a harbour wharf
 * (docs/guides/assets/authored-props-placement-2026-12-24.md). Headed, hardware WebGPU only:
 * it runs from the long-run queue, never while the user is at the PC.
 *
 *   node scripts/capture-authored-props.mjs --url http://localhost:5174 --label after
 *   node scripts/capture-authored-props.mjs --url http://localhost:5175 --label before \
 *     --poses docs/qa/authored-props/<date>/after/report.json
 *
 * Poses come from the town plans (AuthoredPropPoses), so a world gives the same
 * shots every run. A `before` run against the control build takes the `after`
 * run's poses with `--poses`: the control's plans hold no yard props to aim at.
 */
import { chromium } from 'playwright';
import sharp from 'sharp';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { prepareVisualPose } from './lib/world-visual-prepare-pose.mjs';
import { captureWorldCanvas } from './lib/world-visual-canvas.mjs';
import { createBrowserErrorMonitor } from './lib/perf-browser-errors.mjs';
import { qaBrowserLaunchOptions } from './lib/perf-environment.mjs';
import { waitForPerfRunLock } from './perf-run-lock.mjs';
import { captureVisualSource } from './lib/world-visual-source.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values: args } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:5174' },
    label: { type: 'string', default: 'after' },
    out: { type: 'string', default: `docs/qa/authored-props/${new Date().toISOString().slice(0, 10)}` },
    burgs: { type: 'string' },
    poses: { type: 'string' },
    // Comma-separated pose ids (e.g. 32-harbour-wharf) to capture again after a partial run.
    only: { type: 'string' },
    world: { type: 'string', default: 'ilondar' },
    viewport: { type: 'string', default: '1920x1080' },
  },
});
const [width, height] = args.viewport.split('x').map(Number);
const out = path.join(args.out, args.label);
const CONDITIONS = Object.freeze({
  midday: { hour: 12, weather: 'off', weatherIntensity: 0 },
  // Rooms are lit by their own fires and candles: dusk shows the virtual lights.
  dusk: { hour: 19.4, weather: 'off', weatherIntensity: 0 },
});
const report = { kind: 'authored-props-capture', label: args.label, url: args.url, viewport: { width, height }, shots: [] };
const save = () => writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');

await mkdir(out, { recursive: true });
const release = await waitForPerfRunLock(path.join(root, 'tmp', `perf-browser-${process.platform}.lock`));
let browser = null;
try {
  report.source = await captureVisualSource(args.url, root);
  browser = await chromium.launch({
    headless: false,
    ...qaBrowserLaunchOptions(),
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'],
  });
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const monitor = createBrowserErrorMonitor(page);
  await page.goto(`${args.url}/?qaVisual=1`, { waitUntil: 'domcontentloaded', timeout: 600000 });
  await page.waitForFunction(() => !!window.__worldVisualQa, null, { timeout: 600000 });
  report.adapter = await page.evaluate(async () => {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    return { description: adapter?.info.description, fallback: !!adapter?.info.isFallbackAdapter, backend: window.__editor.terrainView.rendererBackendStatus.mode };
  });
  if (report.adapter.backend !== 'webgpu' || report.adapter.fallback) throw new Error('Hardware WebGPU required for the authored-prop capture.');
  await page.evaluate((world) => window.__worldVisualQa.loadWorld(world), args.world);

  let poses;
  if (args.poses) {
    poses = JSON.parse(await readFile(args.poses, 'utf8')).poses;
  } else {
    const burgs = args.burgs
      ? args.burgs.split(',').map(Number)
      : Object.values(await page.evaluate(() => window.__worldVisualQa.authoredPropBurgs()));
    if (!burgs.length) throw new Error('No burg with a wharf or a farmyard in the first 400 of this world.');
    poses = [];
    for (const burg of [...new Set(burgs)]) {
      const resolved = await page.evaluate((id) => window.__worldVisualQa.authoredPropPoses(id), burg);
      poses.push(...Object.values(resolved).map((pose) => ({ ...pose, id: `${burg}-${pose.id}` })));
    }
  }
  if (args.only) {
    const wanted = new Set(args.only.split(','));
    poses.splice(0, poses.length, ...poses.filter(({ id }) => wanted.has(id)));
  }
  report.poses = poses;
  await save();

  for (const pose of poses) {
    for (const [condition, lighting] of Object.entries(CONDITIONS)) {
      const name = `${pose.id}-${condition}`;
      const shot = { name, pose: pose.id, condition };
      try {
        await page.evaluate((light) => window.__worldVisualQa.setLighting(light), lighting);
        shot.readiness = (await prepareVisualPose(page, pose, { minimumMs: 6000, timeoutMs: 300000 })).readiness;
        await page.evaluate((light) => window.__worldVisualQa.setLighting(light), lighting);
        const png = path.join(out, `${name}.png`);
        await captureWorldCanvas(page, png);
        await sharp(png).resize(960, 540).jpeg({ quality: 84 }).toFile(path.join(out, `${name}.jpg`));
        shot.image = path.basename(png);
      } catch (error) {
        shot.failure = error.stack ?? String(error);
      }
      report.shots.push(shot);
      await save();
    }
  }
  report.browserErrors = monitor.snapshot();
  await save();
  console.log(`${report.shots.filter(({ image }) => image).length}/${report.shots.length} shots in ${out}`);
} finally {
  await browser?.close();
  release?.();
}
