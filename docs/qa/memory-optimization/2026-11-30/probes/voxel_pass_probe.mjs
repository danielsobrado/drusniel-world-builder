// Times each compute pass of the first show, waiting for the GPU queue after each one. Diagnostic only.
// node voxel_pass_probe.mjs <repo> <port> <out.json>
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const [repo, port, out] = process.argv.slice(2);
const mod = await import(pathToFileURL(createRequire(`${repo}/package.json`).resolve('playwright')).href);
const { chromium } = mod.default ?? mod;
const row = { patched: 0, errors: [] };
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default'] });
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on('pageerror', e => row.errors.push(e.message));
  await page.route(/\/voxel\/GpuVoxelChunk\.js/, async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace('await this.renderer.computeAsync(node);', () => { row.patched++; return `
      const t0 = performance.now();
      await this.renderer.computeAsync(node);
      const t1 = performance.now();
      await this.renderer.backend.device.queue.onSubmittedWorkDone();
      (window.__passes ??= []).push({ chunk: this.descriptor.key, pass: computeNodes.indexOf(node), cpuMs: +(t1 - t0).toFixed(1), gpuWaitMs: +(performance.now() - t1).toFixed(1), at: Math.round(performance.now()) });`; });
    await route.fulfill({ response, body });
  });
  await page.goto(`http://localhost:${port}/`, { timeout: 180000 }).catch(() => {});
  await page.waitForFunction('window.__editor?.stylizedSurface?.treeView?.fallbackImpostorRenderers?.length && (!document.querySelector(".loading-overlay") || document.querySelector(".loading-overlay").hidden === true)', null, { timeout: 400000, polling: 250 });
  await page.waitForTimeout(30000);
  await page.evaluate(() => { const f = window.__f = { last: performance.now(), slow: [] };
    const tick = now => { if (now - f.last > 100) f.slow.push({ at: Math.round(now), dt: Math.round(now - f.last) }); f.last = now; requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  await page.waitForTimeout(500);
  row.clickAt = await page.evaluate(() => { window.__f.slow.length = 0; const at = Math.round(performance.now()); document.querySelector('[data-role="voxel-toggle"]').click(); return at; });
  await page.waitForTimeout(12000);
  Object.assign(row, await page.evaluate(() => ({ passes: window.__passes, slow: window.__f.slow })));
} catch (error) { row.failed = String(error).slice(0, 300); } finally { await browser.close(); }
writeFileSync(out, JSON.stringify(row, null, 1));
for (const p of row.passes ?? []) console.log(`+${p.at - row.clickAt}ms chunk ${p.chunk} pass ${p.pass} cpu ${p.cpuMs} wait ${p.gpuWaitMs}`);
console.log('patched', row.patched, 'slow', JSON.stringify(row.slow?.map(s => ({ after: s.at - row.clickAt, dt: s.dt }))), row.failed ?? '', row.errors);
