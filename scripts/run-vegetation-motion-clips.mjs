import { chromium } from 'playwright';
import sharp from 'sharp';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { prepareVisualPose } from './lib/world-visual-prepare-pose.mjs';
import { qaBrowserLaunchOptions } from './lib/perf-environment.mjs';
import { waitForPerfRunLock } from './perf-run-lock.mjs';
import { readVegetationResponse, withVegetationResponse } from './lib/vegetation-response/url.mjs';
import { MOTION_CLIPS, clipSchedule, edgeContrast, foliageMask, linearLuminance, temporalError } from './lib/vegetation-response/motionClips.mjs';
import { applyClipFrame, holdRenderLoop, releaseRenderLoop, stepFrames } from './lib/vegetation-response/motionPage.mjs';

/**
 * Vegetation response motion clips (plan V09/V10): one arm on one server. Each clip is drawn
 * three times on a held render loop and a fixed 1/60 s clock: live (consecutive frames, the
 * temporal filter as shipped), reference (each frame held until the filter converges over its
 * jitter cycle) and mask (material families, D24). Headed and GPU-bound: long-run queue only.
 */
/** The race's loser may still reject (a reload destroys its context): keep that from being unhandled. */
const guarded = promise => { promise.catch(() => {}); return promise; };
const { values: args } = parseArgs({ options: {
  url: { type: 'string' }, arm: { type: 'string' }, poses: { type: 'string', default: 'canopy-sky,grassland,core-rainforest,town' },
  clips: { type: 'string', default: MOTION_CLIPS.join(',') }, frames: { type: 'string', default: '30' },
  warmup: { type: 'string', default: '32' }, converge: { type: 'string', default: '32' }, out: { type: 'string' },
} });
if (!args.url || !args.out) throw new Error('--url and --out are required.');
const root = fileURLToPath(new URL('../', import.meta.url));
const frames = Number(args.frames), warmup = Number(args.warmup), converge = Number(args.converge);
const clips = args.clips.split(','), CLOCK = 600, SCALE = { width: 800, height: 450 };
for (const clip of clips) clipSchedule(clip, { recordFrames: frames });
const fixture = JSON.parse(await readFile(path.join(root, 'scripts/fixtures/environment-look-shots.json'), 'utf8'));
const poses = args.poses.split(',').map(id => fixture.poses.find(pose => pose.id === id) ?? (() => { throw new Error(`Unknown pose ${id}`); })())
  .sort((a, b) => (a.world !== 'procedural') - (b.world !== 'procedural'));
const out = path.resolve(root, args.out);
await mkdir(out, { recursive: true });
const report = { startedAt: new Date().toISOString(), url: args.url, arm: args.arm ?? null, frames, warmup, converge, scale: SCALE, clips: [] };
const save = () => writeFile(path.join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);

function resolveBurgPose({ burgId, along = 0.35 }) {
  const store = window.__editor.terrainView.worldStore, field = store.generator.ensureSettlementField();
  const entry = field.entries.find(item => Number(item.settlement.id) === burgId);
  const street = field.ensurePlan(entry).plan.streets.find(item => item.kind === 'main' && !item.avenue);
  const [ex, ez] = [...street.points].sort((a, b) => Math.hypot(...b) - Math.hypot(...a))[0];
  const cx = entry.settlement.cellX * store.tileSize, cz = -entry.settlement.cellZ * store.tileSize;
  return { x: cx + ex * along, z: cz - ez * along, yaw: Math.atan2(ex, -ez) };
}

async function grab(page, kind) {
  const handle = await page.evaluateHandle(() => window.__editor.terrainView.renderer.domElement);
  try {
    const png = await handle.asElement().screenshot();
    const { data, info } = await sharp(png).resize(SCALE.width, SCALE.height, { kernel: 'cubic' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    return { png, value: kind === 'mask' ? foliageMask(data, info.channels) : linearLuminance(data, info.channels) };
  } finally { await handle.dispose(); }
}

async function drawPass(page, base, schedule, { settleFrames, kind, keep }) {
  const values = [];
  await page.evaluate(holdRenderLoop);
  try {
    await page.evaluate(applyClipFrame, { base, frame: { ...schedule[0], rebase: false }, clock: CLOCK });
    await page.evaluate(stepFrames, warmup);
    for (const frame of schedule) {
      await page.evaluate(applyClipFrame, { base, frame, clock: CLOCK });
      await page.evaluate(stepFrames, settleFrames);
      const { png, value } = await grab(page, kind);
      if (keep?.includes(frame.frame)) await writeFile(path.join(keep.dir, `${kind}-${String(frame.frame).padStart(3, '0')}.png`), png);
      values.push(value);
    }
  } finally { await page.evaluate(releaseRenderLoop); }
  return values;
}

const release = await waitForPerfRunLock(path.join(root, 'tmp', `perf-browser-${process.platform}.lock`));
let browser;
try {
  browser = await chromium.launch({ headless: false, ...qaBrowserLaunchOptions(), args: [
    '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default', '--force_high_performance_gpu',
    '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  page.on('pageerror', error => console.error('pageerror', error.message));
  for (let attempt = 1; ; attempt++) { // reload after a network change aborted the module requests
    const url = new URL(args.url);
    url.searchParams.set('qaVisual', '1');
    await page.goto(withVegetationResponse(url.href, args.arm), { waitUntil: 'domcontentloaded', timeout: 600000 });
    const aborted = new Promise(resolve => {
      const watch = message => { if (/ERR_NETWORK_CHANGED/.test(message.text())) { page.off('console', watch); resolve(); } };
      page.on('console', watch);
    });
    // A cold load compiles for minutes: wait the full 600 s unless a network change aborted it.
    const loaded = await Promise.race([
      guarded(page.waitForFunction(() => !!window.__worldVisualQa, null, { timeout: 600000, polling: 1000 })),
      guarded(aborted.then(() => page.waitForFunction(() => !!window.__worldVisualQa, null, { timeout: 30000, polling: 1000 }))),
    ]).then(() => true, () => false);
    if (loaded) break;
    if (attempt >= 3) throw new Error('The QA page did not load in three attempts.');
  }
  report.vegetationResponse = await readVegetationResponse(page);
  report.adapter = await page.evaluate(async () => {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance', featureLevel: 'compatibility' });
    return { vendor: adapter?.info.vendor, architecture: adapter?.info.architecture, description: adapter?.info.description,
      fallback: !!(adapter?.info.isFallbackAdapter ?? adapter?.isFallbackAdapter), backend: window.__editor.terrainView.rendererBackendStatus.mode };
  });
  let world = 'procedural';
  for (const requested of poses) {
    if (requested.world !== world) { await page.evaluate(name => window.__worldVisualQa.loadWorld(name), requested.world); world = requested.world; }
    const pose = { ...requested, ...(requested.burgId !== undefined ? await page.evaluate(resolveBurgPose, requested) : {}), mode: 'fly', heightAboveGround: 1.7 };
    for (const clip of clips) {
      const weather = clip === 'gust' ? 'forest-storm' : 'off', shot = { pose: requested.id, hour: 12, weather };
      const result = { pose: requested.id, clip, weather };
      report.clips.push(result);
      console.log(`Motion ${requested.id} ${clip}`);
      try {
        await page.evaluate(shot => window.__worldVisualQa.setLighting(shot), shot);
        await prepareVisualPose(page, pose, { timeoutMs: 300000 });
        await page.evaluate(() => window.__worldVisualQa.settleLighting());
        await page.evaluate(() => window.__worldVisualQa.resetWeatherState?.());
        if (weather !== 'off') await page.evaluate(() => window.__worldVisualQa.warmWeather(8));
        await page.evaluate(() => { window.__worldVisualQa.setCaptureUi(true); window.__worldVisualQa.setAvatarVisible(false); });
        const schedule = clipSchedule(clip, { recordFrames: frames });
        const dir = path.join(out, `${requested.id}-${clip}`);
        await mkdir(dir, { recursive: true });
        const keep = Object.assign([0, Math.floor(frames / 2), frames - 1], { dir });
        const live = await drawPass(page, pose, schedule, { settleFrames: 1, kind: 'live', keep });
        const reference = await drawPass(page, pose, schedule, { settleFrames: converge, kind: 'reference', keep });
        await page.evaluate(() => window.__worldVisualQa.setDiagnosticMode('D24'));
        await page.evaluate(() => window.__worldVisualQa.settle({ minimumMs: 1000 }));
        const masks = await drawPass(page, pose, schedule, { settleFrames: 2, kind: 'mask' });
        await page.evaluate(() => window.__worldVisualQa.setDiagnosticMode('D00'));
        const edges = live.map((frame, index) => edgeContrast(frame, reference[index], SCALE.width)).filter(Number.isFinite);
        Object.assign(result, { passed: true, error: temporalError(live, reference, masks),
          edge: edges.length ? edges.reduce((a, b) => a + b, 0) / edges.length : Number.NaN,
          foliagePixels: masks.reduce((sum, mask) => sum + mask.reduce((a, b) => a + b, 0), 0) / masks.length });
      } catch (error) {
        Object.assign(result, { passed: false, failure: error.message });
        await page.evaluate(releaseRenderLoop).catch(() => {});
        await page.evaluate(() => window.__worldVisualQa.setDiagnosticMode('D00')).catch(() => {});
      } finally {
        await page.evaluate(() => window.__worldVisualQa.setVegetationLabTime(null)).catch(() => {});
        await save();
      }
    }
  }
  report.finishedAt = new Date().toISOString();
  report.passed = report.clips.every(clip => clip.passed);
  await save();
} finally {
  await browser?.close();
  await release();
}
process.exitCode = report.passed ? 0 : 1;
