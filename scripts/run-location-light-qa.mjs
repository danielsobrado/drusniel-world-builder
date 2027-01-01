#!/usr/bin/env node
/**
 * Location lighting A/B on the native GPU: the same poses, hour and weather for every arm, one fresh page an arm.
 *   node scripts/run-location-light-qa.mjs --site showcase-deep-workings --out tmp/light-qa/mine \
 *     --arms "on=;off=entranceLight=0&wetRock=0&spectralIce=0" [--hours 12,0] [--walk 30] [--headed] [--video]
 * Stills need no focus. Timings (--walk) want --headed and a quiet GPU.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import yaml from 'js-yaml';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { PERF_CHROMIUM_GPU_ARGS, readPerfEnvironment } from './lib/perf-environment.mjs';
import { createBrowserErrorMonitor } from './lib/perf-browser-errors.mjs';

const { values: args } = parseArgs({ options: {
  url: { type: 'string', default: 'http://localhost:5173/' }, site: { type: 'string' }, out: { type: 'string' },
  arms: { type: 'string', default: 'on=' }, hours: { type: 'string', default: '12' }, weather: { type: 'string', default: 'off' },
  walk: { type: 'string', default: '0' }, headed: { type: 'boolean', default: false }, video: { type: 'boolean', default: false },
  stills: { type: 'string', default: '1' },
} });
const poses = yaml.load(readFileSync('config/qa/location-light.yaml', 'utf8')).sites[args.site];
if (!poses || !args.out) throw new Error('Expected --out and a --site listed in config/qa/location-light.yaml');
mkdirSync(args.out, { recursive: true });
const size = { width: 1600, height: 900 };
const report = { site: args.site, arms: [] };
const browser = await chromium.launch({ headless: !args.headed, channel: args.headed ? undefined : 'chromium', args: [...PERF_CHROMIUM_GPU_ARGS] });
report.environment = await readPerfEnvironment(browser).catch(() => null);

async function pixels(png) {
  const { data } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let luma = 0, white = 0, black = 0;
  for (let i = 0; i < data.length; i += 3) {
    const y = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    luma += y; white += y >= 250; black += y <= 4;
  }
  const n = data.length / 3;
  return { luma: +(luma / n).toFixed(1), whitePct: +(100 * white / n).toFixed(2), blackPct: +(100 * black / n).toFixed(2) };
}

try {
  for (const spec of args.arms.split(';')) {
    const name = spec.slice(0, spec.indexOf('=')), flags = spec.slice(name.length + 1);
    const context = await browser.newContext({ viewport: size, ...(args.video && { recordVideo: { dir: args.out, size } }) });
    const page = await context.newPage();
    const errors = createBrowserErrorMonitor(page);
    const arm = { name, flags, stills: [] };
    report.arms.push(arm);
    const started = Date.now();
    await page.goto(`${args.url}?qaVisual=1&interiorGI=nearby&gpuTimings=1&location=${args.site}&${flags}`, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__worldVisualQa && window.__editor.locations.state === 'inside'
      && document.querySelector('.loading-overlay')?.hidden !== false, null, { timeout: 240_000, polling: 250 });
    arm.loadSeconds = (Date.now() - started) / 1000;
    Object.assign(arm, await page.evaluate(() => {
      const { terrainView, locations } = window.__editor, device = terrainView.renderer.backend.device, c = locations.current;
      return { adapter: { webgpu: terrainView.renderer.backend.isWebGPUBackend === true, description: device?.adapterInfo?.description,
        vendor: device?.adapterInfo?.vendor, fallback: device?.adapterInfo?.isFallbackAdapter },
      entrance: { sources: c.entrance?.sources.length ?? 0, ready: Boolean(c.entrance?.ready) }, optics: Boolean(c.optics) };
    }));
    if (!arm.adapter.webgpu || arm.adapter.fallback) throw new Error('Hardware WebGPU required');
    await page.evaluate(() => window.__worldVisualQa.setCaptureUi(true));
    for (const hour of args.hours.split(',').map(Number)) {
      await page.evaluate(options => window.__worldVisualQa.setLighting(options), { hour, weather: args.weather });
      if (args.stills === '1') for (const [pose, [x, y, z, yaw, pitch]] of Object.entries(poses)) {
        await page.evaluate(p => window.__editor.playerController.placeAt(p), { x, y, z, yaw, pitch });
        await page.waitForTimeout(3000);
        const png = await page.screenshot();
        await sharp(png).jpeg({ quality: 88 }).toFile(`${args.out}/${pose}-h${hour}-${name}.jpg`);
        arm.stills.push({ pose, hour, ...await pixels(png), ...await page.evaluate(() => {
          const c = window.__editor.locations.current;
          return { scale: c.optics?.scale ?? null, outdoors: c.optics?.outdoors ?? null, exposure: c.postProcessing?.settings.toneMapping.exposure ?? null };
        }) });
      }
    }
    if (Number(args.walk) > 0) {
      arm.walk = await page.evaluate(walk, { poses: Object.values(poses), seconds: Number(args.walk) });
    }
    arm.errors = errors.snapshot();
    await context.close();
  }
} finally { await browser.close(); }

/** The camera glides through the poses by the clock, so arms see the same views. GPU time is read one frame in eight. */
async function walk({ poses, seconds }) {
  const { playerController, terrainView: { renderer } } = window.__editor, { backend } = renderer;
  const frames = [], gpu = [], submit = [], start = performance.now();
  let last = null, pending = null, n = 0;
  const tick = () => new Promise(resolve => requestAnimationFrame(resolve));
  while (performance.now() - start < seconds * 1000) {
    const now = await tick();
    const at = Math.min(poses.length - 1.0001, (performance.now() - start) / (seconds * 1000) * (poses.length - 1));
    const i = Math.floor(at), t = at - i, [a, b] = [poses[i], poses[i + 1]];
    const turn = Math.atan2(Math.sin(b[3] - a[3]), Math.cos(b[3] - a[3]));
    playerController.placeAt({ x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, z: a[2] + (b[2] - a[2]) * t, yaw: a[3] + turn * t, pitch: a[4] + (b[4] - a[4]) * t });
    if (last !== null) frames.push(now - last);
    last = now;
    // Three resolves nothing while tracking is off, so it goes off only after the request.
    if (pending) continue;
    if (!backend.trackTimestamp) backend.trackTimestamp = ++n % 8 === 0;
    else {
      pending = renderer.resolveTimestampsAsync('render').then(ms => { if (ms > 0) gpu.push(ms); }, () => {}).finally(() => { pending = null; });
      backend.trackTimestamp = false;
    }
  }
  backend.trackTimestamp = false;
  await pending;
  const stat = v => { v.sort((x, y) => x - y); const q = p => +(v[Math.min(v.length - 1, Math.floor(p * v.length))] ?? NaN).toFixed(2); return { n: v.length, p50: q(.5), p95: q(.95), p99: q(.99), max: q(1) }; };
  const over33 = frames.filter(v => v > 33.3).length, over50 = frames.filter(v => v > 50).length;
  return { frame: stat(frames), over33, over50, gpu: stat(gpu), textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries };
}

writeFileSync(`${args.out}/report.json`, JSON.stringify(report, null, 1));
for (const arm of report.arms) console.log(JSON.stringify({ name: arm.name, load: arm.loadSeconds, adapter: arm.adapter, entrance: arm.entrance, walk: arm.walk, errors: arm.errors?.byMessage }));
for (const arm of report.arms) for (const s of arm.stills) console.log(arm.name, s.pose, 'h' + s.hour, 'luma', s.luma, 'white%', s.whitePct, 'black%', s.blackPct, 'scale', s.scale?.toFixed?.(3));
