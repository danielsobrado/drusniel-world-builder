// Interleaved A/B of lazyTreeFallback. node ab_probe.mjs <repo> <repeats> <out.json>
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const [repo, repeats, out] = [process.argv[2], Number(process.argv[3]), process.argv[4]];
const mod = await import(pathToFileURL(createRequire(`${repo}/package.json`).resolve('playwright')).href);
const { chromium } = mod.default ?? mod;
const rows = [];
for (let run = 0; run < repeats; run++) for (const flag of run % 2 ? [1, 0] : [0, 1]) {
  const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default'] });
  const row = { run, flag, errors: [] };
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    page.on('console', m => { if (m.type() === 'error') row.errors.push(m.text().slice(0, 300)); });
    page.on('pageerror', e => row.errors.push(`pageerror: ${e.message}`));
    const cdp = await page.context().newCDPSession(page);
    const started = Date.now();
    await page.goto(`http://localhost:5174/?lazyTreeFallback=${flag}`, { timeout: 120000 }).catch(() => {});
    await page.waitForFunction('window.__editor?.terrainView?.renderer?.info && (!document.querySelector(".loading-overlay") || document.querySelector(".loading-overlay").hidden === true)', null, { timeout: 300000, polling: 250 });
    row.readyS = +((Date.now() - started) / 1000).toFixed(1);
    await page.waitForTimeout(60000);
    for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
    const heap = await cdp.send('Runtime.getHeapUsage');
    Object.assign(row, await page.evaluate(() => {
      const { terrainView, stylizedSurface } = window.__editor, info = terrainView.renderer.info;
      const t = stylizedSurface.treeView, MiB = v => +(v / 2 ** 20).toFixed(1);
      const pool = p => { const meshes = p.flat(); return { meshes: meshes.length, drawn: meshes.reduce((n, m) => n + m.count, 0),
        capacity: meshes.reduce((n, m) => n + m.instanceMatrix.count, 0) }; };
      return { webgpu: terrainView.renderer.backend.isWebGPUBackend === true, totalMiB: MiB(info.memory.total), textureMiB: MiB(info.memory.texturesSize),
        storageMiB: MiB(info.memory.storageAttributesSize), attributeMiB: MiB(info.memory.attributesSize),
        near: pool(t.renderers), proxy: pool(t.proxyRenderers), fallback: pool(t.fallbackImpostorRenderers),
        atlases: t.impostorAtlases.filter(Boolean).length, batches: t.impostorBatches.filter(Boolean).length };
    }));
    row.heapMiB = +(heap.usedSize / 2 ** 20).toFixed(1);
    row.backingMiB = +(heap.backingStorageSize / 2 ** 20).toFixed(1);
    if (run === 0) await page.screenshot({ path: out.replace('.json', `-flag${flag}.png`) });
  } catch (error) { row.failed = String(error); } finally { await browser.close(); }
  rows.push(row); writeFileSync(out, JSON.stringify(rows, null, 1)); console.log(JSON.stringify(row));
}
