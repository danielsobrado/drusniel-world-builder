#!/usr/bin/env node
/**
 * Generated town rooms on the native GPU: the same doorway and room poses for every arm, one fresh page an arm.
 *   node scripts/run-room-light-qa.mjs --burg 11 --rooms 7,12,8 --out tmp/room-qa/marlne \
 *     --arms "on=;off=interiorShadows=0" [--hours 12,0] [--walk 30] [--headed] [--interiorGI nearby]
 * --rooms takes building numbers of the town's plan, or kinds (the first enterable one). Timings (--walk) want --headed.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { PERF_CHROMIUM_GPU_ARGS, readPerfEnvironment } from './lib/perf-environment.mjs';
import { createBrowserErrorMonitor } from './lib/perf-browser-errors.mjs';

const { values: args } = parseArgs({ options: {
  url: { type: 'string', default: 'http://localhost:5173/' }, burg: { type: 'string', default: '11' },
  rooms: { type: 'string', default: 'tavern,chapel,house,shop' }, out: { type: 'string' },
  arms: { type: 'string', default: 'on=' }, hours: { type: 'string', default: '12' }, weather: { type: 'string', default: 'off' },
  walk: { type: 'string', default: '0' }, headed: { type: 'boolean', default: false }, stills: { type: 'string', default: '1' },
  width: { type: 'string', default: '1600' }, height: { type: 'string', default: '900' },
} });
if (!args.out) throw new Error('Expected --out');
mkdirSync(args.out, { recursive: true });
const report = { burg: Number(args.burg), arms: [] };
const browser = await chromium.launch({ headless: !args.headed, channel: args.headed ? undefined : 'chromium', args: [...PERF_CHROMIUM_GPU_ARGS] });
report.environment = await readPerfEnvironment(browser).catch(() => null);
const log = (...parts) => console.log(...parts);

try {
  for (const spec of args.arms.split(';')) {
    const name = spec.slice(0, spec.indexOf('=')), flags = spec.slice(name.length + 1);
    const context = await browser.newContext({ viewport: { width: Number(args.width), height: Number(args.height) } });
    const page = await context.newPage();
    const errors = createBrowserErrorMonitor(page);
    const arm = { name, flags, rooms: [], fallbacks: [] };
    page.on('console', message => { if (message.text().includes('Keeping the standard')) arm.fallbacks.push(message.text()); });
    report.arms.push(arm);
    const query = new URLSearchParams(`qaVisual=1&interiorGI=nearby&gpuTimings=1&${flags}`);
    const started = Date.now();
    await page.goto(`${args.url}?${query}`, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__worldVisualQa && window.__editor?.terrainView?.renderer, null, { timeout: 240_000, polling: 250 });
    arm.adapter = await page.evaluate(() => {
      const { backend } = window.__editor.terrainView.renderer, info = backend.device?.adapterInfo;
      return { webgpu: backend.isWebGPUBackend === true, vendor: info?.vendor, fallback: info?.isFallbackAdapter };
    });
    if (!arm.adapter.webgpu || arm.adapter.fallback) throw new Error('Hardware WebGPU required');
    const plan = await page.evaluate(prepare, { burgId: Number(args.burg), wanted: args.rooms.split(',') });
    arm.loadSeconds = (Date.now() - started) / 1000;
    for (const room of plan.rooms) {
      const entry = { kind: room.kind, index: room.index, stills: [] };
      arm.rooms.push(entry);
      await page.evaluate(pose => window.__worldVisualQa.cut(pose), room.poses.street);
      await page.waitForFunction(id => {
        const site = window.__editor.terrainView.settlementView?.sites.get(id);
        return site?.pavingReady && site.roomIndex;
      }, plan.settlementId, { timeout: 90_000, polling: 100 });
      const approach = Date.now();
      await page.evaluate(pose => window.__worldVisualQa.cut(pose), room.poses.threshold);
      entry.refined = await page.waitForFunction(index => {
        const s = window.__worldVisualQa.interiorConstructionStatus();
        return s.phase === 'visible' && s.buildingIndex === index && s;
      }, room.index, { timeout: 12_000, polling: 50 }).then(handle => handle.jsonValue(), () => null);
      if (!entry.refined) entry.stuck = await page.evaluate(() => window.__worldVisualQa.interiorConstructionStatus());
      entry.refinedSeconds = entry.refined && (Date.now() - approach) / 1000;
      await page.evaluate(() => window.__worldVisualQa.setCaptureUi(true));
      for (const hour of args.hours.split(',').map(Number)) {
        await page.evaluate(options => window.__worldVisualQa.setLighting(options), { hour, weather: args.weather });
        if (args.stills === '1') for (const [pose, camera] of Object.entries(room.poses)) {
          await page.evaluate(camera => window.__worldVisualQa.cut(camera), camera);
          await page.waitForTimeout(2500);
          const png = await page.screenshot();
          await sharp(png).jpeg({ quality: 88 }).toFile(`${args.out}/${room.kind}${room.index}-${pose}-h${hour}-${name}.jpg`);
          const { channels } = await sharp(png).stats();
          entry.stills.push({ pose, hour, luma: +(0.2126 * channels[0].mean + 0.7152 * channels[1].mean + 0.0722 * channels[2].mean).toFixed(1),
            exposure: await page.evaluate(() => window.__worldVisualQa.interiorConstructionStatus().roomExposure) });
        }
        entry.status = await page.evaluate(() => window.__worldVisualQa.interiorConstructionStatus());
      }
      if (Number(args.walk) > 0) entry.walk = await page.evaluate(walk, { poses: room.poses, seconds: Number(args.walk) });
    }
    arm.errors = errors.snapshot();
    await context.close();
    log(JSON.stringify({ name, load: arm.loadSeconds, adapter: arm.adapter, errors: arm.errors?.byMessage, fallbacks: arm.fallbacks }));
    writeFileSync(`${args.out}/report.json`, JSON.stringify(report, null, 1));
    for (const room of arm.rooms) {
      const s = room.status ?? {};
      log(name, room.kind, room.index, 'refined', room.refinedSeconds, s.phase, 'boxes', s.shadowBoxes, 'divider', s.dividerBoxes, 'tree', s.shadowTreeTexels,
        'age', s.ageingActive, 'fallbacks', s.fallbacks, 'bytes', s.frameBytes, 'luma', room.stills.map(v => `${v.pose}@${v.hour}:${v.luma}`).join(' '), room.walk ? JSON.stringify(room.walk) : '');
    }
  }
} finally {
  await browser.close();
  writeFileSync(`${args.out}/report.json`, JSON.stringify(report, null, 1));
}

/** Loads the town and frames each room from its own door and walls. */
async function prepare({ burgId, wanted }) {
  const qa = window.__worldVisualQa;
  await qa.loadStillmeadow(burgId);
  const [{ houseShell }, { reviewCamera, roomPoint }] = await Promise.all([
    import('/src/editor/world/settlements/view/SettlementInteriorGeometry.js'), import('/src/editor/performance/qa/tavern/TavernCameras.js')]);
  const { worldStore } = window.__editor.terrainView, field = worldStore.generator.ensureSettlementField();
  const entry = field.entries.find(item => Number(item.settlement.id) === burgId), { buildings } = field.ensurePlan(entry).plan;
  return { settlementId: entry.settlement.id, rooms: wanted.map(want => {
    const index = /^\d+$/.test(want) ? Number(want) : buildings.findIndex(b => b.kind === want && houseShell(b));
    const building = buildings[index], shell = building && houseShell(building);
    if (!shell) throw new Error(`No enterable ${want} in town ${burgId}`);
    const frame = { building, settlement: entry.settlement, tileSize: worldStore.tileSize };
    const { x0, x1, back, inner, front } = shell, x = building.door.x, mid = (back + inner) / 2;
    const pose = (feet, target) => reviewCamera(frame, { ...roomPoint(frame, feet), y: building.pad }, target, { eyeHeight: 1.7, fovDegrees: 68 });
    return { kind: building.kind, index, poses: {
      street: pose([x, front + 3.2], [x, 1.3, back]), threshold: pose([x, inner], [(x0 + x1) / 2, 1, back]),
      room: pose([x, inner - 1.1], [(x0 + x1 * 2) / 3, 0.9, back]), floor: pose([x, inner - 1.1], [(x0 * 2 + x1) / 3, 0.1, mid]),
      reverse: pose([x, mid], [x, 1.3, front]) } };
  }) };
}

/** In and out of the doorway by the clock, so arms see the same views. GPU time is read one frame in eight. */
async function walk({ poses, seconds }) {
  const { playerController, terrainView: { renderer, floatingOrigin } } = window.__editor, { backend } = renderer;
  const qa = window.__worldVisualQa, frames = [], gpu = [];
  const stops = ['street', 'threshold', 'room', 'reverse', 'room', 'threshold', 'street'].map(key => poses[key]);
  await qa.cut(stops[0]);
  const start = performance.now();
  let last = null, pending = null, n = 0;
  while (performance.now() - start < seconds * 1000) {
    const now = await new Promise(resolve => requestAnimationFrame(resolve));
    const at = Math.min(stops.length - 1.0001, (performance.now() - start) / (seconds * 1000) * (stops.length - 1));
    const i = Math.floor(at), t = at - i, [a, b] = [stops[i], stops[i + 1]];
    playerController.setPose({ ...floatingOrigin.toRender(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t),
      yaw: a.yaw + Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)) * t, pitch: a.pitch + (b.pitch - a.pitch) * t });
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
  return { over33: frames.filter(v => v > 33.3).length, over50: frames.filter(v => v > 50).length, frame: stat(frames), gpu: stat(gpu),
    textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries, dispatches: qa.interiorConstructionStatus().transportDispatches };
}
