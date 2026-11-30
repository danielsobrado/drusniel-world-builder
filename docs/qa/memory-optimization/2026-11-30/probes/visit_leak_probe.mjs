// Which ArrayBuffers created during a location visit are still alive after later visits and forced GC?
// Holds only WeakRefs, so the probe cannot keep anything alive. node visit_leak_probe.mjs <repo> <port> <out.json> [visits]
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const [repo, port, out, visits = '6'] = process.argv.slice(2);
const mod = await import(pathToFileURL(createRequire(`${repo}/package.json`).resolve('playwright')).href);
const { chromium } = mod.default ?? mod;
const result = { source: (await (await fetch(`http://localhost:${port}/__worldVisualSource`)).json()).sourceSha, visits: +visits, errors: [], samples: [] };
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default'] });
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.setDefaultTimeout(300000);
  page.on('pageerror', e => result.errors.push(e.message));
  const cdp = await page.context().newCDPSession(page);
  await page.addInitScript(() => {
    Error.stackTraceLimit = 30;
    const track = window.__track = { visit: 0, list: [], reported: new WeakSet() };
    const MIN = 1024;
    const note = buffer => {
      if (track.visit === 0 || !buffer || buffer.byteLength < MIN || track.reported.has(buffer)) return;
      track.reported.add(buffer);
      const stack = (new Error().stack ?? '').split('\n').slice(3).map(line => line.trim().replace(/^at /, '').replace(/https?:\/\/[^/]+\//, '').replace(/\?[^:)]*/, '')).filter(line => line && !line.includes('<anonymous>')).slice(0, 7);
      track.list.push({ ref: new WeakRef(buffer), bytes: buffer.byteLength, visit: track.visit, stack });
    };
    for (const name of ['Float32Array', 'Float64Array', 'Uint8Array', 'Uint8ClampedArray', 'Uint16Array', 'Uint32Array', 'Int8Array', 'Int16Array', 'Int32Array']) {
      const Original = window[name];
      window[name] = new Proxy(Original, { construct(target, args, newTarget) {
        const value = Reflect.construct(target, args, newTarget === window[name] ? target : newTarget);
        note(value.buffer);
        return value;
      } });
      // Arrays made by the originals (for example by slice) still report the replaced constructor.
      Original.prototype.constructor = window[name];
    }
    const OriginalBuffer = window.ArrayBuffer;
    window.ArrayBuffer = new Proxy(OriginalBuffer, { construct(target, args, newTarget) {
      const value = Reflect.construct(target, args, newTarget === window.ArrayBuffer ? target : newTarget);
      note(value);
      return value;
    } });
    OriginalBuffer.prototype.constructor = window.ArrayBuffer;
  });
  await page.goto(`http://localhost:${port}/`, { waitUntil: 'commit', timeout: 180000 });
  const ready = () => page.waitForFunction(() => {
    const e = window.__editor;
    return e?.locations?.state === 'idle' && !e.locations.active && e.terrainView.getStreamingStatus?.().loading === 0 && e.stylizedSurface?.getPreparationStatus?.().ready === true;
  }, null, { polling: 250, timeout: 400000 });
  await ready();
  await page.waitForTimeout(10000);
  const measure = async () => {
    for (let i = 0; i < 4; i++) await cdp.send('HeapProfiler.collectGarbage');
    const heap = await cdp.send('Runtime.getHeapUsage');
    return +(heap.backingStorageSize / 2 ** 20).toFixed(2);
  };
  for (let visit = 1; visit <= +visits; visit++) {
    await page.evaluate(v => { window.__track.visit = v; }, visit);
    if (!await page.evaluate(() => window.__editor.locations.enter('showcase-deep-workings'))) throw new Error('enter failed');
    await page.waitForTimeout(3000);
    if (!await page.evaluate(() => window.__editor.locations.exit())) throw new Error('exit failed');
    await page.waitForTimeout(5000);
    await ready();
    await page.evaluate(() => { window.__track.visit = 0; });
    result.samples.push({ visit, backingMiB: await measure() });
    console.log(JSON.stringify(result.samples.at(-1)));
  }
  result.survivors = await page.evaluate(() => {
    const groups = new Map();
    for (const entry of window.__track.list) {
      if (!entry.ref.deref()) continue;
      const key = entry.stack.join(' < ');
      const group = groups.get(key) ?? { key, perVisit: {}, count: 0, bytes: 0 };
      group.count++; group.bytes += entry.bytes;
      group.perVisit[entry.visit] = (group.perVisit[entry.visit] ?? 0) + entry.bytes;
      groups.set(key, group);
    }
    return { tracked: window.__track.list.length, groups: [...groups.values()].sort((a, b) => b.bytes - a.bytes).slice(0, 40) };
  });
} catch (error) { result.failed = String(error).slice(0, 400); } finally { await browser.close(); }
writeFileSync(out, JSON.stringify(result, null, 1));
console.log('failed', result.failed ?? 'no', 'errors', result.errors.length, 'tracked', result.survivors?.tracked);
for (const g of result.survivors?.groups.slice(0, 14) ?? []) console.log((g.bytes / 1024).toFixed(1) + ' KiB', 'x' + g.count, JSON.stringify(g.perVisit), '\n    ', g.key.slice(0, 420));
