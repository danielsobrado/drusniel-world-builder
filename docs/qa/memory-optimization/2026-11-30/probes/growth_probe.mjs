// Memory pairs of two frozen servers, then a run that forces real growth from a capacity of 4.
// node growth_probe.mjs <repo> <basePort> <changePort> <out.json>
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const [repo, basePort, changePort, out] = process.argv.slice(2);
const mod = await import(pathToFileURL(createRequire(`${repo}/package.json`).resolve('playwright')).href);
const { chromium } = mod.default ?? mod;
const READY = 'window.__editor?.terrainView?.renderer?.info && (!document.querySelector(".loading-overlay") || document.querySelector(".loading-overlay").hidden === true)';
const result = { memory: [], stress: null };
const save = () => writeFileSync(out, JSON.stringify(result, null, 1));
for (const port of [basePort, changePort]) {
  const source = await (await fetch(`http://localhost:${port}/__worldVisualSource`)).json();
  (result.sources ??= {})[port] = source.sourceSha;
}
console.log(JSON.stringify(result.sources));

async function open(row, run) {
  const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default'] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    row.errors = [];
    page.on('console', m => { if (m.type() === 'error' || /WebGPU|validation|GPUValidation/i.test(m.text()) && m.type() === 'warning') row.errors.push(m.text().slice(0, 300)); });
    page.on('pageerror', e => row.errors.push(`pageerror: ${e.message}`));
    await run(page);
  } catch (error) { row.failed = String(error).slice(0, 400); } finally { await browser.close(); }
}

for (const [pair, order] of [[basePort, changePort], [changePort, basePort]].entries()) for (const port of order) {
  const row = { pair, arm: port === basePort ? 'base' : 'growable' };
  await open(row, async page => {
    const cdp = await page.context().newCDPSession(page);
    const started = Date.now();
    await page.goto(`http://localhost:${port}/`, { timeout: 180000 }).catch(() => {});
    await page.waitForFunction(READY, null, { timeout: 400000, polling: 250 });
    row.readyS = +((Date.now() - started) / 1000).toFixed(1);
    await page.waitForTimeout(60000);
    for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
    const heap = await cdp.send('Runtime.getHeapUsage');
    Object.assign(row, await page.evaluate(() => {
      const { terrainView, stylizedSurface } = window.__editor, m = terrainView.renderer.info.memory, t = stylizedSurface.treeView;
      const MiB = v => +(v / 2 ** 20).toFixed(1);
      const pool = p => p.flat().reduce((o, mesh) => ({ meshes: o.meshes + 1, drawn: o.drawn + mesh.count, capacity: o.capacity + mesh.instanceMatrix.count }), { meshes: 0, drawn: 0, capacity: 0 });
      return { webgpu: terrainView.renderer.backend.isWebGPUBackend === true, totalMiB: MiB(m.total), near: pool(t.renderers),
        fallback: pool(t.fallbackImpostorRenderers), batches: t.impostorBatches.filter(Boolean).length };
    }));
    row.backingMiB = +(heap.backingStorageSize / 2 ** 20).toFixed(1);
  });
  result.memory.push(row); save(); console.log(JSON.stringify(row));
}

const stress = result.stress = {};
await open(stress, async page => {
  let patched = 0;
  await page.route(/StylizedTreeView\.js/, async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace('FALLBACK_START_CAPACITY = 256', () => { patched++; return 'FALLBACK_START_CAPACITY = 4'; });
    await route.fulfill({ response, body });
  });
  await page.addInitScript(() => {
    const log = window.__growth = { events: [], overflow: 0, hiddenWhileDrawn: 0, drops: 0, peak: 0, samples: 0, largestChildren: 0 };
    const last = new Map();
    const watch = () => {
      const t = window.__editor?.stylizedSurface?.treeView;
      if (t?.fallbackImpostorRenderers?.length) {
        log.samples++;
        t.fallbackImpostorRenderers.forEach((parts, index) => parts.forEach((mesh, part) => {
          const key = `${index}:${part}`, capacity = mesh.instanceMatrix.count, previous = last.get(key);
          if (mesh.count > capacity) log.overflow++;
          if (mesh.count > 0 && (!mesh.visible || mesh.parent !== t.root)) log.hiddenWhileDrawn++;
          if (previous !== undefined && capacity !== previous) log.events.push({ key, from: previous, to: capacity, count: mesh.count });
          last.set(key, capacity);
          log.peak = Math.max(log.peak, mesh.count);
        }));
        const named = t.root.children.filter(child => child.name.startsWith('stylized-pine-impostor-fallback')).length;
        log.largestChildren = Math.max(log.largestChildren, named);
        log.expectedChildren = t.fallbackImpostorRenderers.flat().length;
      }
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  });
  const query = new URLSearchParams({ qa: 'chunk-cross', duration: 20, warmup: 8, settle: 1, download: 0, autostart: 1, speed: 'run' });
  await page.goto(`http://localhost:${changePort}/?${query}`, { timeout: 180000 }).catch(() => {});
  await page.waitForFunction(() => window.__perfQa?.status === 'done', null, { timeout: 480000, polling: 500 });
  Object.assign(stress, await page.evaluate(() => {
    const r = window.__perfQa.getReport();
    return { ...window.__growth, settled: r.scenario.settle?.settled, growths: r.counters?.treeFallbackPoolGrowths,
      droppedForest: r.counters?.forestInstancesDroppedByCapacity, droppedStylized: r.counters?.stylizedInstancesDroppedByCapacity,
      fallback: r.counters?.treeFallbackImpostorInstances, maxFrameMs: r.summary.dt.maxMs };
  }));
  stress.patched = patched;
  await page.screenshot({ path: out.replace('.json', '-stress.png') });
});
save();
console.log('stress', JSON.stringify({ ...stress, events: stress.events?.length, firstEvents: stress.events?.slice(0, 6) }));
