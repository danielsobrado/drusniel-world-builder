// Which buffers from middle location visits survive, and what retains them? One heap snapshot at the end, with
// object-id watermarks taken after chosen visits, so buffers can be dated however they were created.
// node visit_heap_probe.mjs <repo> <port> <out.json> <visit|modes|selftest> [cycles]
import { createWriteStream, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { explainBuffers } from './heap_retainers.mjs';
const [repo, port, out, mode, cyclesArg = '8'] = process.argv.slice(2);
const cycles = +cyclesArg, from = 3, to = cycles - 2; // Cycles from+1..to are judged.
if (!['visit', 'modes', 'selftest'].includes(mode) || to <= from) throw new Error('bad mode or too few cycles');
const mod = await import(pathToFileURL(createRequire(`${repo}/package.json`).resolve('playwright')).href);
const { chromium } = mod.default ?? mod;
const result = { mode, cycles, judgedCycles: [from + 1, to], errors: [], samples: [], watermarks: {} };
if (mode !== 'selftest') result.source = (await (await fetch(`http://localhost:${port}/__worldVisualSource`)).json()).sourceSha;
const save = () => writeFileSync(out, JSON.stringify(result, null, 1));
const snapshotFile = out.replace('.json', '.heapsnapshot');
const browser = await chromium.launch({ headless: mode === 'selftest', args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default'] });
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.setDefaultTimeout(300000);
  page.on('pageerror', e => result.errors.push(e.message));
  const cdp = await page.context().newCDPSession(page);
  const ready = () => page.waitForFunction(() => {
    const e = window.__editor;
    return e?.locations?.state === 'idle' && !e.locations.active && e.terrainView.getStreamingStatus?.().loading === 0 && e.stylizedSurface?.getPreparationStatus?.().ready === true;
  }, null, { polling: 250, timeout: 400000 });
  if (mode === 'selftest') await page.setContent('<p>x</p>');
  else { await page.goto(`http://localhost:${port}/`, { waitUntil: 'commit', timeout: 180000 }); await ready(); await page.waitForTimeout(10000); }
  let lastId = 0;
  cdp.on('HeapProfiler.lastSeenObjectId', event => { lastId = event.lastSeenObjectId; });
  await cdp.send('HeapProfiler.enable');
  await cdp.send('HeapProfiler.startTrackingHeapObjects', { trackAllocations: false });
  for (let cycle = 0; cycle <= cycles; cycle++) {
    if (cycle) {
      if (mode === 'visit') {
        if (!await page.evaluate(() => window.__editor.locations.enter('showcase-deep-workings'))) throw new Error('enter failed');
        await page.waitForTimeout(3000);
        if (!await page.evaluate(() => window.__editor.locations.exit())) throw new Error('exit failed');
      } else if (mode === 'modes') {
        await page.evaluate(async () => {
          const { viewModeController: view, locations } = window.__editor, before = view.mode;
          view.setMode(locations.walkMode, { spawn: view.readFocusWorld({ x: 0, z: 0 }) });
          await new Promise(resolve => setTimeout(resolve, 3000));
          view.setMode(before);
        });
      } else {
        // Known answer: each cycle leaks one 180224-byte buffer through a named path and one 4096-byte buffer is freed.
        await page.evaluate(() => { ((window.leakRoot ??= { list: [] }).list).push({ payload: new Float32Array(45056) }); window.temporary = new ArrayBuffer(4096); });
      }
      if (mode !== 'selftest') { await page.waitForTimeout(5000); await ready(); }
    }
    for (let i = 0; i < 4; i++) await cdp.send('HeapProfiler.collectGarbage');
    await page.waitForTimeout(1500); // Object-id updates arrive on a timer.
    result.watermarks[cycle] = lastId;
    const heap = await cdp.send('Runtime.getHeapUsage');
    result.samples.push({ cycle, backingMiB: +(heap.backingStorageSize / 2 ** 20).toFixed(3), heapMiB: +(heap.usedSize / 2 ** 20).toFixed(1), lastId });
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
    if (!(result.watermarks[to] > result.watermarks[from])) throw new Error('object-id watermarks did not advance');
    result.survivors = explainBuffers(snapshotFile, { minId: result.watermarks[from], maxId: result.watermarks[to] });
    // The census must account for the memory the browser reports, or an empty answer would mean nothing.
    const expected = to - from;
    if (mode === 'selftest' && (result.survivors.matched.count !== expected || result.survivors.bySize[180224] !== expected || !JSON.stringify(result.survivors.groups).includes('leakRoot'))) throw new Error(`self-test: wanted ${expected} leaked buffers through leakRoot, got ${JSON.stringify(result.survivors.bySize)}`);
    result.coverage = +(result.survivors.allBuffers.MiB / result.samples.at(-1).backingMiB).toFixed(3);
  } catch (error) { result.failed = `analysis: ${error.message}`; }
}
rmSync(snapshotFile, { force: true });
save();
const s = result.survivors;
console.log('failed', result.failed ?? 'no', 'errors', result.errors.length, 'coverage', result.coverage, s && JSON.stringify({ snapshotMiB: s.snapshotMiB, nodes: s.nodes, allBuffers: s.allBuffers, matched: s.matched, bySize: s.bySize }).slice(0, 900));
for (const g of s?.groups.slice(0, 8) ?? []) console.log(`${(g.bytes / 1024).toFixed(1)} KiB x${g.count}`, JSON.stringify(g.sizes).slice(0, 160), '\n    ', g.key.slice(0, 900));
