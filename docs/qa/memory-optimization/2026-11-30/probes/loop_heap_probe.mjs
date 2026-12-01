// What keeps the ArrayBuffers that accumulate while the player moves? Follows the 600 m loop, notes heap-object ids
// after warm-up and later, then explains the buffers created between those marks that are still alive at the end.
// node --max-old-space-size=12288 loop_heap_probe.mjs <repo> <port> <out.json> <loop|selftest> [warm=12] [until=24] [end=36]
// Checks STOP, real input and open browsers every minute. An early stop takes no snapshot and is not a result.
import { createWriteStream, existsSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { explainBuffers } from './heap_retainers.mjs';
const [repo, port, out, mode, warm = '12', until = '24', end = '36'] = process.argv.slice(2);
const marks = { warm: +warm, until: +until, end: +end }, selftest = mode === 'selftest';
if (!['loop', 'selftest'].includes(mode) || !(marks.warm < marks.until && marks.until < marks.end)) throw new Error('bad mode or marks');
const here = path.dirname(fileURLToPath(import.meta.url)), STEP_MS = selftest ? 1500 : 60000;
const run = file => execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, file)], { encoding: 'utf8' }).trim();
function stopReason(startedAt) {
  if (selftest) return null;
  if (existsSync(path.join(here, 'STOP'))) return 'STOP file';
  const open = run('browsers.ps1');
  if (open) return `browser open: ${open}`;
  const idle = Number(run('idle.ps1'));
  return !Number.isFinite(idle) || idle < (Date.now() - startedAt) / 1000 - 5 ? `PC used ${idle} s ago` : null;
}
const { chromium } = await import(pathToFileURL(createRequire(`${repo}/package.json`).resolve('playwright')).href).then(m => m.default ?? m);
const result = { mode, marks, errors: [], samples: [], watermarks: {}, routePatched: 0 };
if (!selftest) result.source = (await (await fetch(`http://localhost:${port}/__worldVisualSource`)).json()).sourceSha;
const save = () => writeFileSync(out, JSON.stringify(result, null, 1));
const snapshotFile = out.replace('.json', '.heapsnapshot');
const browser = await chromium.launch({ headless: selftest, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default'] });
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on('pageerror', e => result.errors.push(e.message));
  page.on('crash', () => result.errors.push('page crashed'));
  const cdp = await page.context().newCDPSession(page);
  if (selftest) await page.setContent('<p>x</p>');
  else {
    await page.route('**/qa/PerfQaHarness.js*', async route => {
      const response = await route.fetch();
      const body = (await response.text()).replace('this.config.route ? new QaRouteWalker(this.config.route) : null', () => {
        result.routePatched++;
        return '(window.__walker = new QaRouteWalker(window.__route))';
      });
      await route.fulfill({ response, body });
    });
    await page.addInitScript(() => {
      window.__route = Array.from({ length: 60 }, (_, i) => ({ x: 600 * Math.sin(i / 60 * 2 * Math.PI), z: 600 * (1 - Math.cos(i / 60 * 2 * Math.PI)) }));
    });
    const query = new URLSearchParams({ qa: 'chunk-cross', duration: (marks.end + 10) * 60, warmup: 8, download: 0, autostart: 1, speed: 'run' });
    await page.goto(`http://localhost:${port}/?${query}`, { timeout: 180000 }).catch(() => {});
    await page.waitForFunction(() => window.__perfQa?.status === 'running', null, { timeout: 480000, polling: 500 });
    if (result.routePatched !== 1 || !await page.evaluate(() => Boolean(window.__walker))) throw new Error('The route walker did not take effect.');
  }
  let lastId = 0;
  cdp.on('HeapProfiler.lastSeenObjectId', event => { lastId = event.lastSeenObjectId; });
  await cdp.send('HeapProfiler.enable');
  await cdp.send('HeapProfiler.startTrackingHeapObjects', { trackAllocations: false });
  const started = Date.now();
  for (let minute = 1; minute <= marks.end; minute++) {
    // Known answer: each step leaks one 65536-byte buffer through a named path and drops another.
    if (selftest) await page.evaluate(() => { ((window.loopLeak ??= { kept: new Map() }).kept).set(performance.now(), { pixels: new Uint8Array(65536) }); window.dropped = new Uint8Array(32768); });
    await page.waitForTimeout(Math.max(0, minute * STEP_MS - (Date.now() - started)));
    result.stoppedEarly = stopReason(started);
    if (result.stoppedEarly) throw new Error(`stopped early: ${result.stoppedEarly}`);
    if (![marks.warm, marks.until, marks.end].includes(minute) && minute % 2) continue;
    for (let i = 0; i < 4; i++) await cdp.send('HeapProfiler.collectGarbage');
    await page.waitForTimeout(1500); // Object-id updates arrive on a timer.
    const heap = await cdp.send('Runtime.getHeapUsage');
    if (minute === marks.warm) result.watermarks.warm = lastId;
    if (minute === marks.until) result.watermarks.until = lastId;
    result.samples.push({ minute, backingMiB: +(heap.backingStorageSize / 2 ** 20).toFixed(3), heapMiB: +(heap.usedSize / 2 ** 20).toFixed(1), lastId,
      ...(selftest ? {} : await page.evaluate(() => {
        const e = window.__editor, o = e.terrainView.floatingOrigin.getState(), s = e.playerController.state;
        return { rendererMiB: +(e.terrainView.renderer.info.memory.total / 2 ** 20).toFixed(1), at: [Math.round(s.x + o.x), Math.round(s.z + o.z)], waypoint: window.__walker.index, hops: window.__walker.hops,
          bakeEntries: e.stylizedSurface.materialBakeRuntime?.getStats().entries,
          placement: { entries: e.stylizedSurface.preparedPlacement?.entries.size, MiB: +((e.stylizedSurface.preparedPlacement?.arrayBytes ?? 0) / 2 ** 20).toFixed(1) } };
      })) });
    save();
    console.log(JSON.stringify(result.samples.at(-1)));
  }
  await cdp.send('HeapProfiler.stopTrackingHeapObjects', { reportProgress: false }).catch(() => {});
  const file = createWriteStream(snapshotFile);
  cdp.on('HeapProfiler.addHeapSnapshotChunk', ({ chunk }) => file.write(chunk));
  await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
  await new Promise(resolve => file.end(resolve));
} catch (error) { result.failed = String(error).slice(0, 500); } finally { await browser.close(); save(); }
if (!result.failed) {
  try {
    if (!(result.watermarks.until > result.watermarks.warm)) throw new Error('object-id watermarks did not advance');
    result.survivors = explainBuffers(snapshotFile, { minId: result.watermarks.warm, maxId: result.watermarks.until, minBytes: 1024 });
    result.coverage = +(result.survivors.allBuffers.MiB / result.samples.at(-1).backingMiB).toFixed(3);
    const expected = marks.until - marks.warm;
    if (selftest && (result.survivors.bySize[65536] !== expected || result.survivors.matched.count !== expected || !JSON.stringify(result.survivors.groups).includes('loopLeak'))) {
      throw new Error(`self-test: wanted ${expected} buffers of 65536 bytes through loopLeak, got ${JSON.stringify(result.survivors.bySize)}`);
    }
  } catch (error) { result.failed = `analysis: ${error.message}`; }
}
rmSync(snapshotFile, { force: true });
save();
const s = result.survivors;
console.log('failed', result.failed ?? 'no', 'errors', result.errors.length, 'coverage', result.coverage, s && JSON.stringify({ allBuffers: s.allBuffers, matched: s.matched }));
for (const g of s?.groups.slice(0, 12) ?? []) console.log(`${(g.bytes / 1024).toFixed(1)} KiB x${g.count}`, JSON.stringify(g.sizes).slice(0, 160), '\n    ', g.key.slice(0, 700));
process.exit(result.failed ? 1 : 0);
