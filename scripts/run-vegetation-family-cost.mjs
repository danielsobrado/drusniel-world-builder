/**
 * Per-family GPU cost by ablation: `node scripts/run-vegetation-family-cost.mjs --url <server> [--out file]`.
 * WebGPU timestamps bracket passes, not draws, so a family's cost is the median sampled GPU frame
 * (all passes, shadows included) with every family drawn minus the same with that family hidden,
 * at a frozen look-fixture pose. Rounds alternate the order so drift cancels.
 */
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { prepareVisualPose } from './lib/world-visual-prepare-pose.mjs';
import { familyCosts } from './lib/vegetation-family-cost.mjs';

const { values: args } = parseArgs({ options: {
  url: { type: 'string' }, out: { type: 'string', default: 'tmp/vegetation-family-cost.json' },
  poses: { type: 'string', default: 'core-rainforest,core-wetland,core-deciduous,grassland' },
  families: { type: 'string', default: 'trees,bushes,grass,details,flowers,rocks,tropical,debris,shore,aquatic,town' },
  frames: { type: 'string', default: '480' }, rounds: { type: 'string', default: '2' },
} });
if (!args.url) throw new Error('Usage: node scripts/run-vegetation-family-cost.mjs --url <server>');
const fixture = JSON.parse(fs.readFileSync('scripts/fixtures/environment-look-shots.json', 'utf8'));
const families = args.families.split(','), frames = Number(args.frames), rounds = Number(args.rounds);
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default',
  '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
page.setDefaultTimeout(300000);
await page.goto(`${args.url}/?qaVisual=1&gpuTimings=1`, { waitUntil: 'domcontentloaded', timeout: 600000 });
await page.waitForFunction(() => !!window.__worldVisualQa?.gpuProfiler, null, { timeout: 600000 });

const measure = (hidden) => page.evaluate(async ({ hidden, frames }) => {
  const qa = window.__worldVisualQa, profiler = qa.gpuProfiler;
  qa.layers.set(hidden ? { [hidden]: false } : {});
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  for (let i = 0; i < 30; i += 1) await frame();
  const totals = []; let previous = profiler.latestSample;
  for (let i = 0; i < frames; i += 1) {
    await frame();
    const sample = profiler.latestSample;
    if (sample && sample !== previous && Number.isFinite(sample.totalMs)) totals.push(sample.totalMs);
    previous = sample;
  }
  qa.layers.restore();
  return totals;
}, { hidden, frames });

const report = { url: args.url, frames, rounds, poses: {} };
for (const id of args.poses.split(',')) {
  const pose = fixture.poses.find(entry => entry.id === id);
  if (!pose) throw new Error(`No look-fixture pose ${id}`);
  await page.evaluate(() => window.__worldVisualQa.setLighting({ hour: 12, weather: 'off' }));
  await prepareVisualPose(page, pose, { minimumMs: 6000, timeoutMs: 300000 });
  await page.evaluate(async () => { const qa = window.__worldVisualQa; await qa.setLighting({ hour: 12, weather: 'off' });
    await qa.settleLighting(); qa.setAvatarVisible(false); qa.setVegetationLabTime(600); });
  const runs = [];
  for (let round = 0; round < rounds; round += 1) {
    const order = [null, ...families];
    for (const hidden of round % 2 ? order.reverse() : order) runs.push({ hidden, totals: await measure(hidden) });
  }
  await page.evaluate(() => window.__worldVisualQa.setVegetationLabTime(null));
  report.poses[id] = familyCosts(runs);
  console.log(id, JSON.stringify(report.poses[id]));
}
fs.writeFileSync(args.out, JSON.stringify(report, null, 2));
console.log('wrote', args.out);
await browser.close();
