// Highest fallback instance count per tree prototype on each route. node demand_probe.mjs <repo> <out.json>
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const [repo, out] = process.argv.slice(2);
const mod = await import(pathToFileURL(createRequire(`${repo}/package.json`).resolve('playwright')).href);
const { chromium } = mod.default ?? mod;
const ROUTES = [['start', 0, 0], ['forest', 2005, 2941], ['taiga', -6951, 10379], ['rainforest', 12991, -1419],
  ['temperate-rainforest', 10119, 5719], ['grassland', -1869, -4003], ['taiga-fast', -6951, 10379, 1], ['forest-fast', 2005, 2941, 1]];
const rows = [];
for (const [name, x, z, boost] of ROUTES) {
  const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default'] });
  const row = { name, x, z, fast: Boolean(boost), errors: [] };
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    page.on('pageerror', e => row.errors.push(e.message));
    await page.addInitScript(() => {
      const peak = window.__fallbackPeak = { beforeAtlases: {}, after: {}, samples: 0, capacity: 0 };
      setInterval(() => {
        const t = window.__editor?.stylizedSurface?.treeView;
        if (!t?.fallbackImpostorRenderers?.length) return;
        const target = t.impostorBatches.some(Boolean) ? peak.after : peak.beforeAtlases;
        peak.samples++;
        t.fallbackImpostorRenderers.forEach((parts, i) => {
          if (!parts.length) return;
          peak.capacity = Math.max(peak.capacity, parts[0].instanceMatrix.count);
          if (parts[0].count > (target[i] ?? 0)) target[i] = parts[0].count;
        });
      }, 50);
    });
    const query = new URLSearchParams({ qa: 'chunk-cross', x, z, duration: 20, warmup: 8, settle: 1, download: 0, autostart: 1, speed: 'run',
      ...(boost ? { explorationBoost: 1 } : {}) });
    await page.goto(`http://localhost:5174/?${query}`, { timeout: 120000 }).catch(() => {});
    await page.waitForFunction(() => window.__perfQa?.status === 'done', null, { timeout: 420000, polling: 500 });
    Object.assign(row, await page.evaluate(() => {
      const r = window.__perfQa.getReport(), p = window.__fallbackPeak;
      return { ...p, settled: r.scenario.settle?.settled, dropped: r.counters?.forestInstancesDroppedByCapacity };
    }));
  } catch (error) { row.failed = String(error).slice(0, 300); } finally { await browser.close(); }
  rows.push(row); writeFileSync(out, JSON.stringify(rows, null, 1));
  const max = o => Math.max(0, ...Object.values(o ?? {}));
  console.log(name, 'samples', row.samples, 'max/prototype boot', max(row.beforeAtlases), 'after', max(row.after),
    'prototypes', Object.keys(row.after ?? {}).length, 'total', Object.values(row.after ?? {}).reduce((a, b) => a + b, 0),
    'capacity', row.capacity, 'settled', row.settled, 'errors', row.errors.length, row.failed ?? '');
}
