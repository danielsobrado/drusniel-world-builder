// Does the terrain bake cache explain the ArrayBuffer growth per location visit, and does its limit stop it?
// node bake_cache_probe.mjs <repo> <port> <out.json> <visits> [maxEntries]
// maxEntries is changed only in the served page, and the run fails unless the live cache uses it.
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const [repo, port, out, visits, limit = '0'] = process.argv.slice(2);
const mod = await import(pathToFileURL(createRequire(`${repo}/package.json`).resolve('playwright')).href);
const { chromium } = mod.default ?? mod;
const result = { source: (await (await fetch(`http://localhost:${port}/__worldVisualSource`)).json()).sourceSha,
  visits: +visits, requestedLimit: +limit || null, patched: 0, errors: [], samples: [] };
const save = () => writeFileSync(out, JSON.stringify(result, null, 1));
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default'] });
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.setDefaultTimeout(300000);
  page.on('pageerror', e => result.errors.push(e.message));
  if (+limit) await page.route('**/terrain-material-bake.yaml*', async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/(maxEntries"?\s*:\s*)192/, (_, key) => { result.patched++; return key + limit; });
    await route.fulfill({ response, body });
  });
  const cdp = await page.context().newCDPSession(page);
  await page.goto(`http://localhost:${port}/`, { waitUntil: 'commit', timeout: 180000 });
  const ready = () => page.waitForFunction(() => {
    const e = window.__editor, bake = e?.stylizedSurface?.materialBakeRuntime;
    return e?.locations?.state === 'idle' && !e.locations.active && e.terrainView.getStreamingStatus?.().loading === 0
      && e.stylizedSurface?.getPreparationStatus?.().ready === true && bake?.getStats().inFlight === 0;
  }, null, { polling: 250, timeout: 400000 });
  await ready();
  await page.waitForTimeout(10000);
  result.liveLimit = await page.evaluate(() => { const { maxEntries, maxBytes } = window.__editor.stylizedSurface.materialBakeRuntime.config.cache; return { maxEntries, maxBytes }; });
  if (+limit && result.liveLimit.maxEntries !== +limit) throw new Error(`limit did not take effect: ${JSON.stringify(result.liveLimit)}`);
  await page.evaluate(() => { window.__keys = new Map(window.__editor.terrainView.slots.filter(s => s.descriptor).map(s => [s.descriptor.key, s.forestFloorKey])); });
  for (let visit = 0; visit <= +visits; visit++) {
    if (visit) {
      if (!await page.evaluate(() => window.__editor.locations.enter('showcase-deep-workings'))) throw new Error('enter failed');
      await page.waitForTimeout(3000);
      if (!await page.evaluate(() => window.__editor.locations.exit())) throw new Error('exit failed');
      await page.waitForTimeout(5000);
      await ready();
      await page.waitForTimeout(2000);
    }
    for (let i = 0; i < 4; i++) await cdp.send('HeapProfiler.collectGarbage');
    const heap = await cdp.send('Runtime.getHeapUsage');
    const sample = { visit, backingMiB: +(heap.backingStorageSize / 2 ** 20).toFixed(3), ...await page.evaluate(() => {
      const bake = window.__editor.stylizedSurface.materialBakeRuntime, s = bake.getStats(), perChunk = {};
      let cacheBytes = 0;
      for (const entry of bake.cache.entries.values()) {
        perChunk[entry.slotKey] = (perChunk[entry.slotKey] ?? 0) + 1;
        const buffers = new Set();
        const walk = (value, depth) => {
          if (!value || typeof value !== 'object' || depth > 4) return;
          if (ArrayBuffer.isView(value)) { buffers.add(value.buffer); return; }
          for (const child of Object.values(value)) walk(child, depth + 1);
        };
        walk(entry.value, 0);
        for (const buffer of buffers) cacheBytes += buffer.byteLength;
      }
      const changed = [];
      for (const slot of window.__editor.terrainView.slots) {
        if (!slot.descriptor) continue;
        const before = window.__keys.get(slot.descriptor.key);
        if (before !== slot.forestFloorKey) changed.push({ chunk: slot.descriptor.key, before, after: slot.forestFloorKey });
        window.__keys.set(slot.descriptor.key, slot.forestFloorKey);
      }
      return { entries: s.entries, accountedMiB: +(s.residentBytes / 2 ** 20).toFixed(3), cacheBuffersMiB: +(cacheBytes / 2 ** 20).toFixed(3),
        leases: s.activeLeases, evictions: s.evictions, builds: s.buildsCompleted,
        duplicatedChunks: Object.entries(perChunk).filter(([, n]) => n > 1).map(([k, n]) => `${k} x${n}`).slice(0, 8), changedKeys: changed.length, changedSample: changed.slice(0, 2) };
    }) };
    result.samples.push(sample); save();
    const { changedSample, ...shown } = sample;
    console.log(JSON.stringify(shown));
  }
} catch (error) { result.failed = String(error).slice(0, 400); } finally { await browser.close(); save(); }
console.log('failed', result.failed ?? 'no', 'live limit', JSON.stringify(result.liveLimit), 'patched', result.patched, 'errors', result.errors.length);
console.log('last changed keys', JSON.stringify(result.samples.at(-1)?.changedSample));
