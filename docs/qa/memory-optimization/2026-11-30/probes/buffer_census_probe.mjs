// Every live ArrayBuffer after each cycle, however it was created, and the objects that hold the ones that accumulate.
// node buffer_census_probe.mjs <repo> <port> <out.json> <visit|modes> [cycles]
// Uses Runtime.queryObjects. Remote handles are released after each census, so the probe keeps nothing alive.
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const [repo, port, out, mode, cycles = '8'] = process.argv.slice(2);
if (!['visit', 'modes'].includes(mode)) throw new Error('mode must be visit or modes');
const mod = await import(pathToFileURL(createRequire(`${repo}/package.json`).resolve('playwright')).href);
const { chromium } = mod.default ?? mod;
const result = { source: (await (await fetch(`http://localhost:${port}/__worldVisualSource`)).json()).sourceSha, mode, cycles: +cycles, errors: [], samples: [] };
const save = () => writeFileSync(out, JSON.stringify(result, null, 1));
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default'] });
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.setDefaultTimeout(300000);
  page.on('pageerror', e => result.errors.push(e.message));
  const cdp = await page.context().newCDPSession(page);
  await page.goto(`http://localhost:${port}/`, { waitUntil: 'commit', timeout: 180000 });
  const ready = () => page.waitForFunction(() => {
    const e = window.__editor;
    return e?.locations?.state === 'idle' && !e.locations.active && e.terrainView.getStreamingStatus?.().loading === 0 && e.stylizedSurface?.getPreparationStatus?.().ready === true;
  }, null, { polling: 250, timeout: 400000 });
  await ready();
  await page.waitForTimeout(10000);
  await page.evaluate(() => { window.__census = { seen: new WeakMap() }; });

  /** Calls `fn(array, ...args)` in the page on every live instance of a prototype. */
  const onAll = async (expression, fn, ...args) => {
    const prototype = await cdp.send('Runtime.evaluate', { expression, objectGroup: 'census' });
    const { objects } = await cdp.send('Runtime.queryObjects', { prototypeObjectId: prototype.result.objectId, objectGroup: 'census' });
    const reply = await cdp.send('Runtime.callFunctionOn', { objectId: objects.objectId, returnByValue: true, objectGroup: 'census',
      functionDeclaration: `function(...args) { return (${fn})(this, ...args); }`, arguments: args.map(value => ({ value })) });
    await cdp.send('Runtime.releaseObjectGroup', { objectGroup: 'census' });
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text);
    return reply.result.value;
  };
  const census = cycle => onAll('ArrayBuffer.prototype', (buffers, number) => {
    const { seen } = window.__census, bySize = {};
    let bytes = 0;
    for (const buffer of buffers) {
      if (!seen.has(buffer)) seen.set(buffer, number);
      bytes += buffer.byteLength;
      const key = `${seen.get(buffer)}:${buffer.byteLength}`;
      bySize[key] = (bySize[key] ?? 0) + 1;
    }
    return { count: buffers.length, MiB: +(bytes / 2 ** 20).toFixed(3), bySize };
  }, cycle);

  let last;
  for (let cycle = 0; cycle <= +cycles; cycle++) {
    if (cycle) {
      if (mode === 'visit') {
        if (!await page.evaluate(() => window.__editor.locations.enter('showcase-deep-workings'))) throw new Error('enter failed');
        await page.waitForTimeout(3000);
        if (!await page.evaluate(() => window.__editor.locations.exit())) throw new Error('exit failed');
      } else {
        await page.evaluate(async () => {
          const { viewModeController: view, locations } = window.__editor, before = view.mode;
          view.setMode(locations.walkMode, { spawn: view.readFocusWorld({ x: 0, z: 0 }) });
          await new Promise(resolve => setTimeout(resolve, 3000));
          view.setMode(before);
        });
      }
      await page.waitForTimeout(5000);
      await ready();
    }
    for (let i = 0; i < 4; i++) await cdp.send('HeapProfiler.collectGarbage');
    const heap = await cdp.send('Runtime.getHeapUsage');
    last = await census(cycle);
    const sample = { cycle, backingMiB: +(heap.backingStorageSize / 2 ** 20).toFixed(3), liveBuffers: last.count, liveMiB: last.MiB };
    result.samples.push(sample); save();
    console.log(JSON.stringify(sample));
  }

  // Buffers first seen in a middle cycle and still alive at the end. The first and last cycles can hold live state.
  const groups = {};
  for (const [key, count] of Object.entries(last.bySize)) {
    const [cycle, size] = key.split(':').map(Number);
    if (cycle < 2 || cycle > +cycles - 2) continue;
    const group = groups[size] ??= { size, perCycle: {}, count: 0 };
    group.perCycle[cycle] = count; group.count += count;
  }
  const middle = +cycles - 3;
  result.accumulating = Object.values(groups).filter(g => Object.keys(g.perCycle).length === middle)
    .map(g => ({ ...g, MiBPerCycle: +(g.size * g.count / middle / 2 ** 20).toFixed(4) })).sort((a, b) => b.MiBPerCycle - a.MiBPerCycle).slice(0, 20);
  save();
  console.log('accumulating every middle cycle:', JSON.stringify(result.accumulating.slice(0, 8)));

  if (result.accumulating.length) {
    const sizes = result.accumulating.map(g => g.size);
    const marked = await onAll('ArrayBuffer.prototype', (buffers, wanted, first, final) => {
      const { seen } = window.__census, targets = window.__census.targets = new WeakSet();
      let count = 0;
      for (const buffer of buffers) if (wanted.includes(buffer.byteLength) && seen.get(buffer) >= first && seen.get(buffer) <= final) { targets.add(buffer); count++; }
      return count;
    }, sizes, 2, +cycles - 2);
    console.log('marked buffers', marked);
    result.holders = [];
    for (let level = 1; level <= 5; level++) {
      const found = await onAll('Object.prototype', (objects, depth) => {
        const { targets } = window.__census, next = new WeakSet(), kinds = {};
        const hit = value => {
          if (value === null || typeof value !== 'object') return false;
          if (targets.has(value)) return true;
          return ArrayBuffer.isView(value) && targets.has(value.buffer);
        };
        for (const object of objects) {
          if (object === window || object === window.__census || targets.has(object) || (ArrayBuffer.isView(object) && targets.has(object.buffer))) continue;
          let field = null;
          try {
            if (object instanceof Map) { for (const [k, v] of object) if (hit(v) || hit(k)) { field = 'Map entry'; break; } }
            else if (object instanceof Set) { for (const v of object) if (hit(v)) { field = 'Set entry'; break; } }
            if (!field && !ArrayBuffer.isView(object)) for (const key of Reflect.ownKeys(object)) {
              const descriptor = Reflect.getOwnPropertyDescriptor(object, key);
              if (descriptor && 'value' in descriptor && hit(descriptor.value)) { field = Array.isArray(object) ? '[index]' : String(key); break; }
            }
          } catch { continue; }
          if (!field) continue;
          next.add(object);
          const name = `${object.constructor?.name ?? 'null'}.${field}`;
          const kind = kinds[name] ??= { count: 0, sample: null };
          kind.count++;
          kind.sample ??= Reflect.ownKeys(object).slice(0, 14).map(String).join(',') + (typeof object.name === 'string' && object.name ? ` name=${object.name}` : '');
        }
        window.__census.targets = next;
        return Object.entries(kinds).sort((a, b) => b[1].count - a[1].count).slice(0, 14).map(([name, kind]) => ({ name, ...kind, level: depth }));
      }, level);
      result.holders.push(found); save();
      console.log('holders, level', level, JSON.stringify(found.slice(0, 5)).slice(0, 900));
      if (!found.length) break;
    }
  }
} catch (error) { result.failed = String(error).slice(0, 500); } finally { await browser.close(); save(); }
console.log('failed', result.failed ?? 'no', 'errors', result.errors.length, result.errors[0] ?? '');
