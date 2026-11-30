// node load_check.mjs <repo> <out.json> <port...>: every page must load fully, with no failed responses.
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const [repo, out, ...ports] = process.argv.slice(2);
const mod = await import(pathToFileURL(createRequire(`${repo}/package.json`).resolve('playwright')).href);
const { chromium } = mod.default ?? mod;
const result = [];
for (const port of ports) {
  const row = { port, bad: [], errors: [] };
  row.source = await (await fetch(`http://localhost:${port}/__worldVisualSource`)).json();
  for (const f of ['TreeLodAssembler.js', 'StylizedTreeView.js', 'lod/InstancePoolGrowth.js']) {
    const r = await fetch(`http://localhost:${port}/src/editor/stylized/${f}`);
    const text = await r.text();
    row[f] = `${r.status} growth=${/InstancePoolGrowth|FALLBACK_START_CAPACITY = 256/.test(text)}`;
  }
  const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('response', r => { if (r.status() >= 400) row.bad.push(`${r.status()} ${r.url()}`); });
    page.on('console', m => { if (m.type() === 'error') row.errors.push(m.text().slice(0, 300)); });
    page.on('pageerror', e => row.errors.push(`pageerror: ${e.message}`));
    const t = Date.now();
    await page.goto(`http://localhost:${port}/`, { timeout: 180000 }).catch(() => {});
    await page.waitForFunction('window.__editor?.stylizedSurface?.treeView?.fallbackImpostorRenderers?.length && (!document.querySelector(".loading-overlay") || document.querySelector(".loading-overlay").hidden === true)', null, { timeout: 300000, polling: 250 });
    row.readyS = (Date.now() - t) / 1000;
    row.capacities = await page.evaluate(() => [...new Set(window.__editor.stylizedSurface.treeView.fallbackImpostorRenderers.flat().map(m => m.instanceMatrix.count))]);
  } catch (e) { row.failed = String(e).slice(0, 300); } finally { await browser.close(); }
  result.push(row); writeFileSync(out, JSON.stringify(result, null, 1)); console.log(JSON.stringify(row));
}
