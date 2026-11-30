// Renderer-accounted bytes (three's own total vs true compressed sizes) and JS heap, on the surface and across location visits.
// node gpu_probe.mjs <repo> <cycles> <out.json>
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const [repo, cycles, out] = [process.argv[2], Number(process.argv[3]), process.argv[4]];
const { chromium } = await import(pathToFileURL(createRequire(`${repo}/package.json`).resolve('playwright')).href)
  .then(m => m.default ?? m);
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
const cdp = await page.context().newCDPSession(page);
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
const result = { snapshots: [], errors };
const ready = '(!document.querySelector(".loading-overlay") || document.querySelector(".loading-overlay").hidden === true)';

async function snapshot(label) {
  for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
  const heap = await cdp.send('Runtime.getHeapUsage');
  const gpu = await page.evaluate(() => {
    const r = window.__editor.terrainView.renderer, info = r.info;
    let compressedReal = 0, compressedCounted = 0, compressed = 0, live = 0;
    const groups = {};
    for (const ref of r._textures._tracked) {
      const t = ref.deref();
      if (!t || !r._textures.has(t)) continue;
      live++;
      let bytes = info.memoryMap.get(t) ?? 0;
      if (t.isCompressedTexture) {
        const levels = t.isCubeTexture ? t.images.flatMap(f => f.mipmaps ?? []) : t.mipmaps;
        const real = levels.reduce((n, m) => n + (m.data?.byteLength ?? 0), 0);
        compressed++; compressedReal += real; compressedCounted += bytes; bytes = real;
      }
      const kind = t.isRenderTargetTexture || t.isDepthTexture ? 'target' : t.isStorageTexture ? 'storage'
        : t.isCompressedTexture ? 'compressed' : t.isDataArrayTexture || t.isData3DTexture ? 'dataArray' : t.isDataTexture ? 'data' : 'image';
      const g = groups[kind] ??= { count: 0, bytes: 0, top: [] };
      g.count++; g.bytes += bytes;
      g.top.push({ name: t.name || t.constructor.name, w: t.image?.width, h: t.image?.height, d: t.image?.depth, MiB: +(bytes / 2 ** 20).toFixed(2) });
    }
    for (const g of Object.values(groups)) { g.MiB = +(g.bytes / 2 ** 20).toFixed(1); delete g.bytes; g.top = g.top.sort((a, b) => b.MiB - a.MiB).slice(0, 8); }
    const m = {};
    for (const [k, v] of Object.entries(info.memory)) m[k] = /Size$|total/.test(k) ? +(v / 2 ** 20).toFixed(1) : v;
    return { backend: r.backend.isWebGPUBackend === true, memory: m, live, compressed,
      compressedCountedBytes: compressedCounted, compressedRealMiB: +(compressedReal / 2 ** 20).toFixed(1), groups };
  });
  const row = { label, at: new Date().toISOString(), heapMiB: +(heap.usedSize / 2 ** 20).toFixed(1),
    backingStoreMiB: heap.backingStorageSize === undefined ? null : +(heap.backingStorageSize / 2 ** 20).toFixed(1), ...gpu };
  result.snapshots.push(row);
  writeFileSync(out, JSON.stringify(result, null, 1));
  console.log(label, 'total', row.memory.total, 'compressed counted', row.compressedCountedBytes, 'B real', row.compressedRealMiB,
    'MiB heap', row.heapMiB, 'backing', row.backingStoreMiB);
}

try {
  await page.goto('http://localhost:5174/', { timeout: 120000 }).catch(() => {});
  await page.waitForFunction(`window.__editor?.terrainView?.renderer?.info && ${ready}`, null, { timeout: 300000, polling: 500 });
  result.adapter = await page.evaluate(async () => { const a = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    return { vendor: a?.info.vendor, architecture: a?.info.architecture, fallback: a?.info.isFallbackAdapter }; });
  await page.waitForTimeout(45000);
  await snapshot('surface');
  for (let i = 1; i <= cycles; i++) {
    await page.evaluate(() => { void window.__editor.locations.enter('showcase-stonehold-hall'); });
    await page.waitForFunction(`window.__editor.locations.state === 'inside' && ${ready}`, null, { timeout: 240000, polling: 500 });
    await page.waitForTimeout(5000);
    await snapshot(`inside-${i}`);
    await page.evaluate(() => { void window.__editor.locations.exit(); });
    await page.waitForFunction(`window.__editor.locations.state === 'idle' && ${ready}`, null, { timeout: 240000, polling: 500 });
    await page.waitForTimeout(15000);
    await snapshot(`returned-${i}`);
  }
} catch (error) {
  result.failed = String(error);
  console.log('FAILED', error.message);
} finally {
  writeFileSync(out, JSON.stringify(result, null, 1));
  console.log('errors', errors.length, errors.slice(0, 5));
  await browser.close();
}
