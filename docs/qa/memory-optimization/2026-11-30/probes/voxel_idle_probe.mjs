// Live checks of voxel chunks that are created only when first shown. Headed Chromium, one page at a time.
// node voxel_idle_probe.mjs memory <repo> <out.json> <basePort> <changePort>
// node voxel_idle_probe.mjs toggle <repo> <out.json> <basePort> <changePort>
// node voxel_idle_probe.mjs watch <repo> <out.json> <basePort> <changePort>
// node voxel_idle_probe.mjs early <repo> <out.json> <basePort> <changePort>
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const [mode, repo, out, basePort, changePort] = process.argv.slice(2);
const mod = await import(pathToFileURL(createRequire(`${repo}/package.json`).resolve('playwright')).href);
const { chromium } = mod.default ?? mod;
const READY = 'window.__editor?.stylizedSurface?.treeView?.fallbackImpostorRenderers?.length && (!document.querySelector(".loading-overlay") || document.querySelector(".loading-overlay").hidden === true)';
const rows = [];

/** Voxel state as a user and the scene see it. */
const voxelState = page => page.evaluate(() => {
  const editor = window.__editor, roots = [];
  editor.terrainView.scene.traverse(o => { if (o.name?.startsWith('gpu-marching-cubes-root-')) roots.push(o); });
  const button = document.querySelector('[data-role="voxel-toggle"]'), info = editor.terrainView.renderer.info;
  let arrayMiB = 0;
  for (const root of roots) root.traverse(o => { for (const a of Object.values(o.geometry?.attributes ?? {})) if (a.isStorageBufferAttribute) arrayMiB += a.array.byteLength / 2 ** 20; });
  return { roots: roots.length, visibleRoots: roots.filter(r => r.visible).length, positionNormalMiB: +arrayMiB.toFixed(1),
    button: button?.textContent.trim(), disabled: button?.disabled, applyDisabled: document.querySelector('[data-role="voxel-apply"]')?.disabled,
    status: document.querySelector('[data-role="voxel-status"]')?.textContent, totalMiB: +(info.memory.total / 2 ** 20).toFixed(1) };
});

async function open(port, row, run) {
  row.port = port;
  row.arm = port === basePort ? 'base' : 'change';
  row.source = (await (await fetch(`http://localhost:${port}/__worldVisualSource`)).json()).sourceSha;
  row.hasP3 = /get idle\(\)/.test(await (await fetch(`http://localhost:${port}/src/editor/voxel/GpuVoxelWorld.js`)).text());
  row.errors = []; row.bad = [];
  const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default'] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    page.on('response', r => { if (r.status() >= 400) row.bad.push(`${r.status()} ${r.url()}`); });
    page.on('console', m => { if (m.type() === 'error' || (m.type() === 'warning' && /WebGPU|validation/i.test(m.text()))) row.errors.push(m.text().slice(0, 300)); });
    page.on('pageerror', e => row.errors.push(`pageerror: ${e.message}`));
    const started = Date.now();
    await page.goto(`http://localhost:${port}/`, { timeout: 180000 }).catch(() => {});
    await page.waitForFunction(READY, null, { timeout: 400000, polling: 250 });
    row.readyS = +((Date.now() - started) / 1000).toFixed(1);
    await run(page);
  } catch (error) { row.failed = String(error).slice(0, 400); } finally { await browser.close(); }
  rows.push(row);
  writeFileSync(out, JSON.stringify(rows, null, 1));
  console.log(JSON.stringify(row));
}

if (mode === 'memory') {
  for (const [pair, order] of [[basePort, changePort], [changePort, basePort]].entries()) for (const port of order) {
    const row = { pair };
    await open(port, row, async page => {
      const cdp = await page.context().newCDPSession(page);
      await page.waitForTimeout(60000);
      for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
      row.backingMiB = +((await cdp.send('Runtime.getHeapUsage')).backingStorageSize / 2 ** 20).toFixed(1);
      row.webgpu = await page.evaluate(() => window.__editor.terrainView.renderer.backend.isWebGPUBackend === true);
      row.voxel = await voxelState(page);
    });
  }
}

if (mode === 'toggle') for (const port of [basePort, changePort]) {
  const row = { steps: {} };
  await open(port, row, async page => {
    const click = role => page.evaluate(r => document.querySelector(`[data-role="${r}"]`).click(), role);
    const step = async name => { row.steps[name] = await voxelState(page); };
    await page.waitForTimeout(15000);
    await step('hidden');
    await click('voxel-apply'); // A stamp made while hidden must be in the chunks when they appear.
    await page.waitForTimeout(500);
    await step('stampedWhileHidden');
    await page.evaluate(() => { const f = window.__frames = { last: performance.now(), max: 0 };
      const tick = now => { f.max = Math.max(f.max, now - f.last); f.last = now; requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { window.__frames.max = 0; });
    const shown = Date.now();
    await click('voxel-toggle');
    await page.waitForFunction(() => {
      let count = 0;
      window.__editor.terrainView.scene.traverse(o => { if (o.name?.startsWith('gpu-marching-cubes-root-') && o.visible) count++; });
      return count === 9;
    }, null, { timeout: 60000, polling: 50 });
    row.showMs = Date.now() - shown;
    await page.waitForTimeout(2000);
    row.maxFrameWhileShowingMs = +(await page.evaluate(() => window.__frames.max)).toFixed(1);
    await step('shown');
    await page.screenshot({ path: out.replace('.json', `-${row.arm}-shown.png`) });
    await click('voxel-toggle');
    await page.waitForTimeout(500);
    await step('hiddenAgain');
    await page.screenshot({ path: out.replace('.json', `-${row.arm}-hidden.png`) });
    await click('voxel-toggle');
    await page.waitForTimeout(500);
    await step('shownAgain');
  });
}

// Follows the first show for 20 s: every slow frame, the FPS readout and the picture at several points.
if (mode === 'watch') for (const [round, order] of [[basePort, changePort], [changePort, basePort]].entries()) for (const port of order) {
  const row = { round, timeline: [] };
  await open(port, row, async page => {
    const fps = () => page.evaluate(() => [...document.querySelectorAll('*')].filter(e => e.children.length < 3 && /AVG FPS/i.test(e.textContent)).at(-1)?.parentElement?.textContent.trim().slice(0, 40));
    await page.waitForTimeout(30000);
    row.fpsBefore = await fps();
    await page.evaluate(() => { const f = window.__slow = { t0: performance.now(), last: performance.now(), frames: 0, slow: [], started: 0 };
      const tick = now => { const dt = now - f.last; f.last = now; f.frames++; if (dt > 100) f.slow.push({ at: Math.round(now - f.t0), dt: Math.round(dt) }); requestAnimationFrame(tick); };
      requestAnimationFrame(tick); });
    await page.waitForTimeout(5000);
    await page.evaluate(() => { const f = window.__slow; f.framesBefore = f.frames; f.slowBefore = f.slow.length; f.clickAt = Math.round(performance.now() - f.t0); document.querySelector('[data-role="voxel-toggle"]').click(); });
    for (const seconds of [1, 3, 6, 10, 20]) {
      const elapsed = await page.evaluate(() => performance.now() - window.__slow.t0 - window.__slow.clickAt);
      await page.waitForTimeout(Math.max(0, seconds * 1000 - elapsed));
      row.timeline.push({ seconds, fps: await fps(), frames: await page.evaluate(() => window.__slow.frames - window.__slow.framesBefore), slow: await page.evaluate(() => window.__slow.slow.slice(window.__slow.slowBefore).map(s => ({ afterClickMs: s.at - window.__slow.clickAt, dt: s.dt }))) });
      if ([3, 20].includes(seconds)) await page.screenshot({ path: out.replace('.json', `-r${round}-${row.arm}-${seconds}s.png`) });
    }
    row.slowBeforeClick = await page.evaluate(() => window.__slow.slow.slice(0, window.__slow.slowBefore));
    row.final = await voxelState(page);
  });
}

// Are slow frames soon after loading caused by showing the chunks? The same 25 s, with and without the click at 15 s.
if (mode === 'early') for (const [port, click] of [[changePort, true], [changePort, false], [basePort, true], [changePort, false], [basePort, true], [changePort, true]]) {
  const row = { click };
  await open(port, row, async page => {
    await page.evaluate(() => { const f = window.__slow = { t0: performance.now(), last: performance.now(), slow: [] };
      const tick = now => { const dt = now - f.last; f.last = now; if (dt > 100) f.slow.push([Math.round(now - f.t0), Math.round(dt)]); requestAnimationFrame(tick); };
      requestAnimationFrame(tick); });
    await page.waitForTimeout(15000);
    if (click) row.clickAt = await page.evaluate(() => { const at = Math.round(performance.now() - window.__slow.t0); document.querySelector('[data-role="voxel-apply"]').click(); document.querySelector('[data-role="voxel-toggle"]').click(); return at; });
    await page.waitForTimeout(10000);
    row.slow = await page.evaluate(() => window.__slow.slow);
    row.final = await voxelState(page);
  });
}
