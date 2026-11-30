// Is each grown mesh drawn in the frame it is swapped in, and how long is that frame?
// node hitch_probe.mjs <repo> <changePort> <out.json> [starts=4,256,256,4] [extraQuery]
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const [repo, port, out, starts = '4,256,256,4', extra = ''] = process.argv.slice(2);
const mod = await import(pathToFileURL(createRequire(`${repo}/package.json`).resolve('playwright')).href);
const { chromium } = mod.default ?? mod;
const result = [];
for (const start of starts.split(',').map(Number)) {
  const row = { start, patchedView: 0, patchedGrowth: 0, errors: [] };
  const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('pageerror', e => row.errors.push(`pageerror: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error') row.errors.push(m.text().slice(0, 300)); });
    await page.route(/StylizedTreeView\.js/, async route => {
      const response = await route.fetch();
      const body = (await response.text()).replace('FALLBACK_START_CAPACITY = 256', () => { row.patchedView++; return `FALLBACK_START_CAPACITY = ${start}`; });
      await route.fulfill({ response, body });
    });
    await page.route(/InstancePoolGrowth\.js/, async route => {
      const response = await route.fetch();
      const body = (await response.text()).replace('this.pool[index] = replacement;', match => {
        row.patchedGrowth++;
        return `${match} for (const mesh of replacement) {
          const entry = { name: mesh.name, count: mesh.count, swap: window.__hitch.frame, draw: null, overlay: window.__hitch.overlay() };
          window.__hitch.grown.push(entry);
          mesh.frustumCulled = false;
          const before = mesh.onBeforeRender;
          mesh.onBeforeRender = function (...args) { entry.draw ??= window.__hitch.frame; return before.apply(this, args); };
        }`;
      });
      await route.fulfill({ response, body });
    });
    await page.addInitScript(() => {
      const h = window.__hitch = { frame: 0, dt: [], grown: [],
        overlay: () => { const o = document.querySelector('.loading-overlay'); return Boolean(o && !o.hidden); } };
      let last = performance.now();
      const tick = now => { h.dt[h.frame] = +(now - last).toFixed(1); last = now; h.frame++; requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    const query = new URLSearchParams({ qa: 'chunk-cross', duration: 20, warmup: 8, settle: 1, download: 0, autostart: 1, speed: 'run', ...Object.fromEntries(new URLSearchParams(extra)) });
    await page.goto(`http://localhost:${port}/?${query}`, { timeout: 180000 }).catch(() => {});
    await page.waitForFunction(() => window.__perfQa?.status === 'done', null, { timeout: 480000, polling: 500 });
    Object.assign(row, await page.evaluate(() => {
      const h = window.__hitch, r = window.__perfQa.getReport();
      // The tick runs before the game's and then increments frame, so work labelled n shows in dt[n].
      for (const g of h.grown) { g.frames = h.dt.slice(g.swap - 2, g.swap + 4); g.sameFrame = g.draw === g.swap; }
      const e = window.__editor; return { slicing: Boolean(e.drawPreparation?.initialInstanceBudget), handoff: { leases: r.counters?.sceneryLodHandoffLeases ?? 0, ready: r.counters?.sceneryLodHandoffDrawsReady ?? 0, timeouts: r.counters?.sceneryLodHandoffTimeouts ?? 0 }, grown: h.grown, growths: r.counters?.treeFallbackPoolGrowths ?? 0, settled: r.scenario.settle?.settled, summary: r.summary.dt };
    }));
  } catch (e) { row.failed = String(e).slice(0, 300); } finally { await browser.close(); }
  result.push(row); writeFileSync(out, JSON.stringify(result, null, 1));
  console.log(JSON.stringify(row));
}
