// A long moving session, with renderer memory, heap and ArrayBuffers sampled after forced garbage collection.
// node soak_probe.mjs <repo> <port> <out.json> <minutes> [extraQuery] [loopRadiusMetres] [loop|line]
// With a loop radius, the project's QaRouteWalker steers around a circle and hops past obstacles.
import { existsSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const [repo, port, out, minutes, extra = '', radius = '0', shape = 'loop'] = process.argv.slice(2);
const mod = await import(pathToFileURL(createRequire(`${repo}/package.json`).resolve('playwright')).href);
const { chromium } = mod.default ?? mod;
const result = { source: (await (await fetch(`http://localhost:${port}/__worldVisualSource`)).json()).sourceSha,
  minutes: +minutes, extra, startedAt: new Date().toISOString(), errors: [], samples: [] };
const here = path.dirname(fileURLToPath(import.meta.url));
/** Why to stop early, or null. Samples are already saved, so nothing recorded is lost. */
function stopReason(startedAt) {
  if (existsSync(path.join(here, 'STOP'))) return 'STOP file';
  const idle = +execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'idle.ps1')], { encoding: 'utf8' });
  const open = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'browsers.ps1')], { encoding: 'utf8' }).trim();
  if (open) return `browser open: ${open}`;
  return idle < (Date.now() - startedAt) / 1000 - 5 ? `PC used ${idle} s ago` : null;
}
const save = () => writeFileSync(out, JSON.stringify(result, null, 1));
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default'] });
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on('pageerror', e => result.errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') result.errors.push(m.text().slice(0, 300)); });
  page.on('crash', () => result.errors.push('page crashed'));
  result.loopRadius = +radius;
  result.shape = shape;
  result.routePatched = 0;
  if (+radius) await page.route('**/qa/PerfQaHarness.js*', async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace('this.config.route ? new QaRouteWalker(this.config.route) : null', () => {
      result.routePatched++;
      return '(window.__soakWalker = new QaRouteWalker(window.__soakRoute))';
    });
    await route.fulfill({ response, body });
  });
  // A line is 400 points, 60 m apart, so it never turns back in an hour.
  await page.addInitScript(([r, kind]) => {
    window.__soakRoute = kind === 'line' ? Array.from({ length: 400 }, (_, i) => ({ x: i * 60 * Math.SQRT1_2, z: -i * 60 * Math.SQRT1_2 })) : Array.from({ length: 60 }, (_, i) => ({ x: r * Math.sin(i / 60 * 2 * Math.PI), z: r * (1 - Math.cos(i / 60 * 2 * Math.PI)) }));
  }, [+radius, shape]);
  const cdp = await page.context().newCDPSession(page);
  await page.addInitScript(() => {
    const s = window.__soak = { frames: 0, over100: 0, over1000: 0, max: 0, last: performance.now(), distance: 0, chunks: 0, at: null, chunk: null };
    const tick = now => {
      const dt = now - s.last; s.last = now; s.frames++;
      if (dt > 100) s.over100++;
      if (dt > 1000) s.over1000++;
      s.max = Math.max(s.max, dt);
      const e = window.__editor, state = e?.playerController?.state;
      if (state && window.__perfQa?.status === 'running') {
        const o = e.terrainView.floatingOrigin.getState(), p = { x: state.x + o.x, z: state.z + o.z };
        if (s.at) s.distance += Math.hypot(p.x - s.at.x, p.z - s.at.z);
        s.at = p;
        const size = e.terrainView.worldStore.chunkSize * e.terrainView.worldStore.tileSize;
        const chunk = `${Math.floor(p.x / size)}:${Math.floor(p.z / size)}`;
        if (chunk !== s.chunk) { s.chunks++; s.chunk = chunk; }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  // Long enough to outlast the capture: the run is stopped by closing the page.
  const query = new URLSearchParams({ qa: 'chunk-cross', duration: (+minutes + 10) * 60, warmup: 8, download: 0, autostart: 1, speed: 'run', ...Object.fromEntries(new URLSearchParams(extra)) });
  await page.goto(`http://localhost:${port}/?${query}`, { timeout: 180000 }).catch(() => {});
  await page.waitForFunction(() => window.__perfQa?.status === 'running', null, { timeout: 480000, polling: 500 });
  if (+radius && (result.routePatched !== 1 || !await page.evaluate(() => Boolean(window.__soakWalker)))) throw new Error('The route walker did not take effect.');
  const started = Date.now();
  for (let minute = 0; minute <= +minutes; minute += 2) {
    await page.waitForTimeout(Math.max(0, minute * 60000 + 15000 - (Date.now() - started)));
    for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
    const heap = await cdp.send('Runtime.getHeapUsage');
    const row = { minute: +((Date.now() - started) / 60000).toFixed(1), heapMiB: +(heap.usedSize / 2 ** 20).toFixed(1), backingMiB: +(heap.backingStorageSize / 2 ** 20).toFixed(1),
      ...await page.evaluate(() => {
        const e = window.__editor, m = e.terrainView.renderer.info.memory, s = window.__soak;
        const row = { status: window.__perfQa.status, totalMiB: +(m.total / 2 ** 20).toFixed(1), textures: m.textures, programs: m.programs, geometries: m.geometries,
          frames: s.frames, over100: s.over100, over1000: s.over1000, maxMs: Math.round(s.max), distance: Math.round(s.distance), chunks: s.chunks, at: s.at && { x: Math.round(s.at.x), z: Math.round(s.at.z) },
          bake: (b => b && { entries: b.entries, MiB: +(b.residentBytes / 2 ** 20).toFixed(2), evictions: b.evictions })(e.stylizedSurface.materialBakeRuntime?.getStats()), hops: window.__soakWalker?.hops ?? null, waypoint: window.__soakWalker?.index ?? null, deviceLost: e.terrainView.renderer._isDeviceLost === true };
        Object.assign(s, { frames: 0, over100: 0, over1000: 0, max: 0 });
        return row;
      }) };
    result.samples.push(row); save();
    console.log(JSON.stringify(row));
    result.stoppedEarly = stopReason(started);
    if (result.stoppedEarly) { save(); console.log('stopped early:', result.stoppedEarly); break; }
  }
} catch (error) { result.failed = String(error).slice(0, 400); } finally { await browser.close(); result.endedAt = new Date().toISOString(); save(); }
console.log('errors', result.errors.length, result.errors.slice(0, 3), result.failed ?? '');
