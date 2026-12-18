/**
 * Matched-site shade breakdown: the same poses on each served build, with the lighting
 * terms split by the world-visual diagnostic modes, on one frozen visual clock.
 * Answers "which term owns this darkness, and did the change move it" — compare arms at
 * one pose, never two poses against each other (they differ in more than the change).
 *
 * Prerequisite: each build is served (`node scripts/serve-world-visual-snapshot.mjs <sha> <port>`).
 * Usage:
 *   node scripts/run-shade-breakdown-qa.mjs --arm B=http://localhost:5196 --arm A=http://localhost:5197
 *     [--poses core-deciduous,grassland] [--modes D00,D01,D16,D17,D19] [--hour 12] [--out tmp/shade-breakdown]
 *     [--calibration B={"leafShadeDepth":1.6}]
 */
import { chromium } from 'playwright';
import sharp from 'sharp';
import { familyTone, footFloorGap } from './lib/foot-floor-gap.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { prepareVisualPose } from './lib/world-visual-prepare-pose.mjs';
import { captureWorldCanvas } from './lib/world-visual-canvas.mjs';
import { captureVisualSource } from './lib/world-visual-source.mjs';
import { regionStats } from './lib/look-metrics.mjs';
import { shadeBreakdownTable } from './lib/shade-breakdown.mjs';
import { waitForPerfRunLock } from './perf-run-lock.mjs';
import { readVegetationResponse, vegetationResponseArg, withVegetationResponse } from './lib/vegetation-response/url.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values: args } = parseArgs({ options: {
  arm: { type: 'string', multiple: true },
  calibration: { type: 'string', multiple: true },
  poses: { type: 'string', default: 'core-deciduous,grassland,core-taiga,core-rainforest' },
  modes: { type: 'string', default: 'D00,D01,D16,D17,D19' },
  hour: { type: 'string', default: '12' },
  out: { type: 'string', default: 'tmp/shade-breakdown' },
  // QA arm of the vegetation response plan, forwarded to arm B only.
  vegetationResponse: { type: 'string' },
} });
const vegetationResponse = vegetationResponseArg(args.vegetationResponse);
const arms = (args.arm ?? []).map((value) => {
  const [name, url] = value.split('=');
  if (!name || !/^https?:\/\//.test(url ?? '')) throw new Error(`--arm must be NAME=URL, got ${value}`);
  return { name, url: url.replace(/\/$/, '') };
});
if (!arms.length) throw new Error('Give at least one --arm NAME=URL.');
// `--calibration NAME={"leafShadeDepth":1.6}`: that arm runs with these foliage calibration
// values over its configured ones, so several arms can sweep one served build.
const calibrations = new Map((args.calibration ?? []).map((value) => {
  const at = value.indexOf('=');
  return [value.slice(0, at), JSON.parse(value.slice(at + 1))];
}));
const modes = args.modes.split(',');
const shot = { weather: 'off', hour: Number(args.hour) };
const CAPTURE_CLOCK_SECONDS = 600;
const FLOOR_SHARE = 0.3;
const fixture = JSON.parse(await readFile(path.join(root, 'scripts/fixtures/environment-look-shots.json'), 'utf8'));
const poses = args.poses.split(',').map((id) => {
  const pose = fixture.poses.find((p) => p.id === id);
  if (!pose) throw new Error(`Unknown pose: ${id}`);
  return pose;
});
const out = path.resolve(root, args.out);
await mkdir(out, { recursive: true });
const report = { startedAt: new Date().toISOString(), shot, floorShare: FLOOR_SHARE, arms: [] };
const save = () => writeFile(path.join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);

async function floor(file) {
  const { data, info } = await sharp(file).removeAlpha().resize(480, 270, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  return regionStats(data, info.width, Math.floor(info.height * (1 - FLOOR_SHARE)), info.height);
}

const release = await waitForPerfRunLock(path.join(root, 'tmp', `perf-browser-${process.platform}.lock`), { timeoutMs: 900000 });
try {
  for (const arm of arms) {
    const entry = { ...arm, source: await captureVisualSource(arm.url, root), poses: [] };
    report.arms.push(entry);
    const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default',
      '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
    try {
      const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
      // A diagnostic mode clones every material: the recompile stalls frames for a while.
      page.setDefaultTimeout(300000);
      await page.goto(withVegetationResponse(`${arm.url}/?qaVisual=1`, arm.name === 'B' ? vegetationResponse : null), { waitUntil: 'domcontentloaded', timeout: 600000 });
      await page.waitForFunction(() => !!window.__worldVisualQa, null, { timeout: 600000 });
      entry.vegetationResponse = await readVegetationResponse(page);
      console.log(arm.name, 'vegetationResponse', entry.vegetationResponse?.requested ?? 'config', entry.vegetationResponse?.activePath);
      if (calibrations.has(arm.name)) {
        entry.calibration = await page.evaluate(async (values) => {
          const { foliageCalibrationState, setFoliageCalibrationOverride } = await import('/src/editor/stylized/forest/foliageCalibration.js');
          setFoliageCalibrationOverride({ ...foliageCalibrationState().configured, ...values });
          return foliageCalibrationState().active;
        }, calibrations.get(arm.name));
      }
      entry.config = await page.evaluate(() => {
        const s = window.__editor.config.stylizedSurface ?? {};
        return { shadowIntensity: s.sky?.shadowIntensity, groundAir: s.sky?.groundAir,
          leafShadowTransmittance: s.trees?.foliageCalibration?.leafShadowTransmittance };
      });
      for (const requested of poses) {
        let pose = { ...requested };
        await page.evaluate((s) => window.__worldVisualQa.setLighting(s), shot);
        if (pose.canopy) {
          await prepareVisualPose(page, { ...pose, mode: 'player', heightAboveGround: 1.7 }, { minimumMs: 6000 });
          pose = { ...pose, ...await page.evaluate((p) => window.__worldVisualQa.findCanopyPose(p), pose) };
        }
        await prepareVisualPose(page, pose, { minimumMs: 6000, timeoutMs: 300000 });
        await page.evaluate((s) => window.__worldVisualQa.setLighting(s), shot);
        await page.evaluate(() => window.__worldVisualQa.settleLighting());
        await page.evaluate((seconds) => {
          const qa = window.__worldVisualQa;
          qa.setVegetationLabTime(seconds); qa.setCaptureUi(true); qa.setAvatarVisible(false);
        }, CAPTURE_CLOCK_SECONDS);
        const result = { id: requested.id, pose, habitat: await page.evaluate((p) => window.__worldVisualQa.habitatAt(p.x, p.z), pose), floor: {} };
        for (const mode of modes) {
          await page.evaluate((m) => window.__worldVisualQa.setDiagnosticMode(m), mode);
          for (let i = 0; i < 30; i += 1) await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
          await page.waitForTimeout(1000);
          const file = path.join(out, `${arm.name}-${requested.id}-${mode}.png`);
          await captureWorldCanvas(page, file);
          result.floor[mode] = await floor(file);
        }
        if (modes.includes('D00') && modes.includes('D24')) {
          const raw = (mode) => sharp(path.join(out, `${arm.name}-${requested.id}-${mode}.png`)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
          const [final, family] = await Promise.all([raw('D00'), raw('D24')]);
          // Near ground only: below 40 % of the frame, where feet are large enough to read.
          result.footFloor = footFloorGap(final.data, family.data, final.info.width, final.info.height, { fromRow: Math.floor(final.info.height * 0.4) });
          result.familyTone = familyTone(final.data, family.data, final.info.width, final.info.height);
          console.log(arm.name, requested.id, 'tone', Object.entries(result.familyTone)
            .map(([id, t]) => `${id} L${t.luma.toFixed(0)} S${t.saturation.toFixed(2)}`).join(' '));
        }
        await page.evaluate(() => { window.__worldVisualQa.setDiagnosticMode('D00'); window.__worldVisualQa.setVegetationLabTime(null); });
        entry.poses.push(result);
        console.log(arm.name, requested.id, Object.entries(result.floor).map(([m, s]) => `${m} ${s.mean.toFixed(1)}`).join(' '),
          result.footFloor ? `foot/floor ${result.footFloor.ratio?.toFixed(3)} (${result.footFloor.edges} edges)` : '');
        await save();
      }
    } finally { await browser.close(); }
  }
  report.table = shadeBreakdownTable(report.arms, modes);
  console.log(report.table.map((row) => row.join('\t')).join('\n'));
} finally {
  await save();
  await release();
}
