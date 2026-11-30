// Which meshes drop instances, and which are still over capacity once the scene settles and at the end.
// node drop_probe.mjs <repo> <port> <out.json> <biome ids, comma separated>
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const [repo, port, out, ids] = process.argv.slice(2);
const mod = await import(pathToFileURL(createRequire(`${repo}/package.json`).resolve('playwright')).href);
const { chromium } = mod.default ?? mod;
const shots = JSON.parse(readFileSync(`${repo}/docs/qa/visual-audit-2026-10-13/procedural-captures.json`)).shots;
const result = { source: (await (await fetch(`http://localhost:${port}/__worldVisualSource`)).json()).sourceSha, rows: [] };
console.log('source', result.source);
for (const id of ids.split(',').map(Number)) {
  const { x, z } = shots.find(shot => shot.id === id), row = { id, x, z, patched: 0, errors: [] };
  const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('pageerror', error => row.errors.push(error.message));
    await page.route(/StylizedLodRuntime\.js/, async handler => {
      const response = await handler.fetch(), text = await response.text();
      const body = text.replace(/if \(dropped > 0\) PerfCounters\.inc\((["'])stylizedInstancesDroppedByCapacity\1, dropped\);/, match => {
        row.patched++;
        return `${match} globalThis.__recordWrite?.(mesh, { prototype: prototypeIndex, part: parts.indexOf(mesh), capacity,
          requested: instances.length, dropped, previous: previousCount });`;
      });
      await handler.fulfill({ response, body });
    });
    await page.addInitScript(() => {
      const log = window.__drops = { events: [], last: new Map(), settled: null, fallbackStart: null };
      const phase = () => { const qa = window.__perfQa; return !qa ? 'loading' : qa.recording ? 'recording' : qa.status === 'running' ? 'warmup' : qa.status; };
      window.__recordWrite = (mesh, write) => {
        const entry = { name: mesh.name, root: mesh.parent?.name ?? null, ...write, phase: phase(), ms: Math.round(performance.now()) };
        log.last.set(mesh.uuid, { mesh, entry });
        if (write.dropped > 0) log.events.push(entry);
      };
      // The latest write to each mesh still in the scene, if it asked for more than it could hold.
      window.__overCapacity = () => [...log.last.values()].filter(({ mesh, entry }) => mesh.parent && entry.dropped > 0)
        .map(({ mesh, entry }) => ({ ...entry, drawn: mesh.count, visible: mesh.visible }));
      setInterval(() => {
        const pool = window.__editor?.stylizedSurface?.treeView?.fallbackImpostorRenderers;
        if (log.fallbackStart === null && pool?.length) log.fallbackStart = Math.max(0, ...pool.flat().map(mesh => mesh.instanceMatrix.count));
        if (!log.settled && window.__perfQa?.recording) log.settled = { ms: Math.round(performance.now()), over: window.__overCapacity() };
      }, 20);
    });
    const query = new URLSearchParams({ qa: 'chunk-cross', x, z, duration: 20, warmup: 8, settle: 1, download: 0, autostart: 1, speed: 'run' });
    await page.goto(`http://localhost:${port}/?${query}`, { timeout: 180000 }).catch(() => {});
    await page.waitForFunction(() => window.__perfQa?.status === 'done', null, { timeout: 480000, polling: 500 });
    Object.assign(row, await page.evaluate(() => {
      const report = window.__perfQa.getReport(), counters = report.counters ?? {}, trees = window.__editor.stylizedSurface.treeView;
      const largest = pool => Math.max(0, ...pool.flat().map(mesh => mesh.instanceMatrix.count));
      const { events, last, settled, fallbackStart } = window.__drops;
      return { events, meshesWritten: last.size, atSettle: settled, atEnd: window.__overCapacity(),
        settleResult: report.scenario.settle?.settled, counted: counters.stylizedInstancesDroppedByCapacity ?? null,
        fallback: { start: fallbackStart, largestNow: largest(trees.fallbackImpostorRenderers), growths: counters.treeFallbackPoolGrowths ?? null },
        nearLargest: largest(trees.renderers), proxyLargest: largest(trees.proxyRenderers) };
    }));
  } catch (error) { row.failed = String(error).slice(0, 300); } finally { await browser.close(); }
  result.rows.push(row); writeFileSync(out, JSON.stringify(result, null, 1));
  console.log(`biome ${id}`, 'patched', row.patched, 'meshes', row.meshesWritten, 'settled', row.settleResult, 'counted', row.counted,
    'event sum', (row.events ?? []).reduce((sum, event) => sum + event.dropped, 0), 'fallback', JSON.stringify(row.fallback),
    'near', row.nearLargest, 'proxy', row.proxyLargest, 'over at settle', row.atSettle?.over.length, 'over at end', row.atEnd?.length,
    'errors', row.errors.length, row.failed ?? '');
  const byMesh = {};
  for (const event of row.events ?? []) {
    const entry = byMesh[`${event.root} / ${event.name} / prototype ${event.prototype} part ${event.part}`] ??=
      { capacity: event.capacity, times: 0, dropped: 0, maxRequested: 0, phases: {}, firstMs: event.ms, lastMs: 0 };
    entry.times++; entry.dropped += event.dropped; entry.maxRequested = Math.max(entry.maxRequested, event.requested);
    entry.phases[event.phase] = (entry.phases[event.phase] ?? 0) + 1; entry.lastMs = event.ms;
  }
  for (const [name, entry] of Object.entries(byMesh)) console.log('   ', name, JSON.stringify(entry));
  for (const [when, list] of [['at settle', row.atSettle?.over], ['at end', row.atEnd]]) {
    for (const item of list ?? []) console.log('    still over', when, item.name, `${item.requested}/${item.capacity}`, 'drawn', item.drawn, 'visible', item.visible);
  }
}
