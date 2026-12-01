// WebGL memory, twice. Unlike view_memory_probe.mjs it does not wait for preparation to report ready; it records what is still pending.
// node webgl_memory_probe.mjs <repo> <port> <out.json>
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const [repo, port, out] = process.argv.slice(2);
const mod = await import(pathToFileURL(createRequire(`${repo}/package.json`).resolve('playwright')).href);
const { chromium } = mod.default ?? mod;
const views = { 'webgl-720': [1280, 720, '?forceWebGL=1'] };
const source = (await (await fetch(`http://localhost:${port}/__worldVisualSource`)).json()).sourceSha;
const rows = [];
for (const [round, order] of [Object.keys(views), Object.keys(views).reverse()].entries()) for (const name of order) {
  const [width, height, query] = views[name], row = { round, name, width, height, source, errors: [], warnings: [], bad: [] };
  const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default'] });
  try {
    const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
    page.on('response', r => { if (r.status() >= 400) row.bad.push(`${r.status()} ${r.url()}`); });
    page.on('console', m => { if (m.type() === 'error') row.errors.push(m.text().slice(0, 300)); else if (m.type() === 'warning' && row.warnings.length < 5) row.warnings.push(m.text().slice(0, 160)); });
    page.on('pageerror', e => row.errors.push(`pageerror: ${e.message}`));
    const cdp = await page.context().newCDPSession(page), started = Date.now();
    await page.goto(`http://localhost:${port}/${query}`, { timeout: 180000 }).catch(() => {});
    await page.waitForFunction(() => {
      const e = window.__editor, overlay = document.querySelector('.loading-overlay');
      return e?.terrainView?.renderer?.info && e.stylizedSurface?.bushView?.meshes.length && (!overlay || overlay.hidden);
    }, null, { timeout: 400000, polling: 250 });
    row.readyS = +((Date.now() - started) / 1000).toFixed(1);
    await page.waitForTimeout(60000);
    for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
    const heap = await cdp.send('Runtime.getHeapUsage');
    row.backingMiB = +(heap.backingStorageSize / 2 ** 20).toFixed(1);
    Object.assign(row, await page.evaluate(() => {
      const e = window.__editor, { renderer } = e.terrainView, m = renderer.info.memory, MiB = v => Number.isFinite(v) ? +(v / 2 ** 20).toFixed(1) : null;
      const pools = {};
      for (const [layer, view] of [['bush', e.stylizedSurface.bushView], ...e.stylizedSurface.detailViews.map(v => [v.layerName, v])]) {
        pools[layer] = { capacities: [...new Set(view.meshes.flat().map(mesh => mesh.instanceMatrix.count))], storageMatrices: view.meshes.flat()[0]?.instanceMatrix.isStorageInstancedBufferAttribute === true };
      }
      const preparation = e.stylizedSurface.getPreparationStatus?.();
      return { preparation: JSON.parse(JSON.stringify(preparation ?? null)), streaming: e.terrainView.getStreamingStatus?.().loading,
        bakeEnabled: e.stylizedSurface.materialBakeRuntime?.enabled ?? null, backend: e.terrainView.rendererBackendStatus.mode, webgpu: renderer.backend.isWebGPUBackend === true, totalMiB: MiB(m.total), texturesMiB: MiB(m.texturesSize), textures: m.textures,
        drawingBuffer: [renderer.domElement.width, renderer.domElement.height], pixelRatio: renderer.getPixelRatio(), pools,
        voxelButton: document.querySelector('[data-role="voxel-toggle"]')?.textContent.trim(), voxelStatus: document.querySelector('[data-role="voxel-status"]')?.textContent };
    }));
    if (round === 0) await page.screenshot({ path: out.replace('.json', `-${name}.png`) });
  } catch (error) { row.failed = String(error).slice(0, 300); } finally { await browser.close(); }
  rows.push(row);
  writeFileSync(out, JSON.stringify(rows, null, 1));
  const { pools, warnings, errors, ...shown } = row;
  console.log(JSON.stringify({ ...shown, errors: errors.length, firstError: errors[0], bush: pools?.bush }));
}
