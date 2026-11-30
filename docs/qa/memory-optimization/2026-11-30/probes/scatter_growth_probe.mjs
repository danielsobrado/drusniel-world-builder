// Live checks of growable bush and ground-detail pools against a frozen baseline. Headed Chromium, one page at a time.
// node scatter_growth_probe.mjs load   <repo> <out.json> <basePort> <changePort>
// node scatter_growth_probe.mjs memory <repo> <out.json> <basePort> <changePort>
// node scatter_growth_probe.mjs growth <repo> <out.json> <changePort> <startCapacity> [extraQuery]
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const [mode, repo, out, ...rest] = process.argv.slice(2);
const mod = await import(pathToFileURL(createRequire(`${repo}/package.json`).resolve('playwright')).href);
const { chromium } = mod.default ?? mod;
const READY = 'window.__editor?.stylizedSurface?.treeView?.fallbackImpostorRenderers?.length && (!document.querySelector(".loading-overlay") || document.querySelector(".loading-overlay").hidden === true)';
const FILES = ['StylizedBushView.js', 'StylizedGroundDetailView.js', 'TreeLodAssembler.js', 'lod/ScatterInstanceRows.js', 'lod/InstancePoolGrowth.js', 'lod/InstanceLodRows.js'];
const rows = [];
const save = row => { rows.push(row); writeFileSync(out, JSON.stringify(rows, null, 1)); };
const sourceOf = async port => (await (await fetch(`http://localhost:${port}/__worldVisualSource`)).json()).sourceSha;

async function open(row, run) {
  const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default'] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    row.errors = []; row.bad = [];
    page.on('response', r => { if (r.status() >= 400) row.bad.push(`${r.status()} ${r.url()}`); });
    page.on('console', m => { if (m.type() === 'error' || (m.type() === 'warning' && /WebGPU|validation/i.test(m.text()))) row.errors.push(m.text().slice(0, 300)); });
    page.on('pageerror', e => row.errors.push(`pageerror: ${e.message}`));
    await page.addInitScript(() => {
      window.__pools = () => {
        const s = window.__editor?.stylizedSurface;
        const views = s ? [['bush', s.bushView], ...(s.detailViews ?? []).map(view => [view.layerName, view])] : [];
        return views.filter(([, view]) => view?.instanceRows).flatMap(([layer, view]) =>
          [[`${layer}-near`, 'near', view, view.meshes], [`${layer}-proxy`, 'proxy', view, view.proxyMeshes ?? []]].filter(p => p[3].length));
      };
      window.__poolSummary = () => Object.fromEntries(window.__pools().map(([key, , , pool]) => {
        const o = { meshes: 0, drawn: 0, capacity: 0, instanceMiB: 0, capacities: [...new Set(pool.flat().map(m => m.instanceMatrix.count))] };
        for (const mesh of pool.flat()) {
          o.meshes++; o.drawn += mesh.count; o.capacity += mesh.instanceMatrix.count; o.instanceMiB += mesh.instanceMatrix.array.byteLength / 2 ** 20;
          for (const a of Object.values(mesh.geometry.attributes)) if (a.isInstancedBufferAttribute) o.instanceMiB += a.array.byteLength / 2 ** 20;
        }
        o.instanceMiB = +o.instanceMiB.toFixed(2);
        return [key, o];
      }));
    });
    await run(page);
  } catch (error) { row.failed = String(error).slice(0, 400); } finally { await browser.close(); }
}

if (mode === 'load') for (const port of rest) {
  const row = { port, source: await sourceOf(port), files: {} };
  for (const file of FILES) {
    const r = await fetch(`http://localhost:${port}/src/editor/stylized/${file}`), text = await r.text();
    row.files[file] = `${r.status} p2=${/SCATTER_START_CAPACITY|requestedCounts|prepare\(counts\)|countAfter|fallback\.map\(records => records\.length\)|fallback\.map\(\(records\) => records\.length\)/.test(text)}`;
  }
  await open(row, async page => {
    const started = Date.now();
    await page.goto(`http://localhost:${port}/`, { timeout: 180000 }).catch(() => {});
    await page.waitForFunction(READY, null, { timeout: 400000, polling: 250 });
    row.readyS = +((Date.now() - started) / 1000).toFixed(1);
    await page.waitForTimeout(30000);
    row.pools = await page.evaluate(() => window.__poolSummary());
  });
  save(row); console.log(JSON.stringify(row));
}

if (mode === 'memory') {
  const [basePort, changePort] = rest;
  for (const [pair, order] of [[basePort, changePort], [changePort, basePort]].entries()) for (const port of order) {
    const row = { pair, arm: port === basePort ? 'base' : 'growable', source: await sourceOf(port) };
    await open(row, async page => {
      const cdp = await page.context().newCDPSession(page), started = Date.now();
      await page.goto(`http://localhost:${port}/`, { timeout: 180000 }).catch(() => {});
      await page.waitForFunction(READY, null, { timeout: 400000, polling: 250 });
      row.readyS = +((Date.now() - started) / 1000).toFixed(1);
      await page.waitForTimeout(60000);
      for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
      const heap = await cdp.send('Runtime.getHeapUsage');
      row.backingMiB = +(heap.backingStorageSize / 2 ** 20).toFixed(1);
      Object.assign(row, await page.evaluate(() => {
        const { renderer } = window.__editor.terrainView;
        return { webgpu: renderer.backend.isWebGPUBackend === true, totalMiB: +(renderer.info.memory.total / 2 ** 20).toFixed(1), pools: window.__poolSummary() };
      }));
    });
    save(row); console.log(JSON.stringify(row));
  }
}

if (mode === 'growth') {
  const [port, start, extra = ''] = rest;
  const row = { start: +start, extra, source: await sourceOf(port), patchedStart: 0, patchedCommit: 0 };
  await open(row, async page => {
    await page.route(/\/lod\/ScatterInstanceRows\.js/, async route => {
      const response = await route.fetch();
      const body = (await response.text()).replace('SCATTER_START_CAPACITY = 1024', () => { row.patchedStart++; return `SCATTER_START_CAPACITY = ${start}`; });
      await route.fulfill({ response, body });
    });
    // Records whether each grown mesh is drawn in the frame it replaces the old one.
    await page.route(/\/lod\/InstancePoolGrowth\.js/, async route => {
      const response = await route.fetch();
      const body = (await response.text()).replace('this.pool[index] = replacement;', match => {
        row.patchedCommit++;
        return `${match} if (this.options.counter) for (const mesh of replacement) {
          const entry = { name: mesh.name, count: mesh.count, capacity: mesh.instanceMatrix.count, swap: window.__grow.frame, draw: null };
          window.__grow.grown.push(entry);
          mesh.frustumCulled = false;
          const before = mesh.onBeforeRender;
          mesh.onBeforeRender = function (...args) { entry.draw ??= window.__grow.frame; return before.apply(this, args); };
        }`;
      });
      await route.fulfill({ response, body });
    });
    await page.addInitScript(() => {
      const g = window.__grow = { frame: 0, dt: [], grown: [], samples: 0, overflow: 0, detached: 0, hidden: 0, missing: 0, missingExamples: [], unexpectedMeshes: 0, hiddenBy: {}, distance: 0, boosted: 0, peak: {} };
      let lastAt = null;
      let last = performance.now();
      const tick = now => {
        g.dt[g.frame] = +(now - last).toFixed(1); last = now; g.frame++;
        const ed = window.__editor, pc = ed?.playerController;
        if (window.__perfQa?.status === 'running' && pc?.state) {
          const o = ed.terrainView.floatingOrigin.getState(), at = { x: pc.state.x + o.x, z: pc.state.z + o.z };
          if (lastAt) g.distance += Math.hypot(at.x - lastAt.x, at.z - lastAt.z);
          lastAt = at;
          if (pc.speedMode?.active) g.boosted++;
        }
        for (const [key, band, view, pool] of window.__pools()) {
          g.samples++;
          pool.forEach((parts, index) => {
            const requested = view.instanceRows.storage[index]?.buckets[band].length ?? 0;
            g.peak[key] = Math.max(g.peak[key] ?? 0, requested);
            for (const mesh of parts) {
              if (mesh.count > mesh.instanceMatrix.count) g.overflow++;
              if (mesh.parent !== view.root) g.detached++;
              // Detail culling hides plants outside the view on purpose.
              if (view.visibility) continue;
              if (mesh.count > 0 && !mesh.visible) { g.hidden++; const h = g.hiddenBy[mesh.name] ??= { frames: 0, first: g.frame, phases: {} }; h.frames++; h.last = g.frame; h.count = mesh.count; const phase = window.__perfQa?.status ?? 'none'; h.phases[phase] = (h.phases[phase] ?? 0) + 1; }
              if (mesh.count !== requested) { g.missing++; if (g.missingExamples.length < 10) g.missingExamples.push({ key, index, count: mesh.count, requested, frame: g.frame }); }
            }
          });
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const query = new URLSearchParams({ qa: 'chunk-cross', duration: 20, warmup: 8, settle: 1, download: 0, autostart: 1, speed: 'run', ...Object.fromEntries(new URLSearchParams(extra)) });
    await page.goto(`http://localhost:${port}/?${query}`, { timeout: 180000 }).catch(() => {});
    await page.waitForFunction(() => window.__perfQa?.status === 'done', null, { timeout: 480000, polling: 500 });
    Object.assign(row, await page.evaluate(() => {
      const { dt, ...log } = window.__grow, r = window.__perfQa.getReport(), e = window.__editor, s = e.stylizedSurface;
      for (const g of log.grown) { g.frames = dt.slice(Math.max(0, g.swap - 2), g.swap + 4); g.sameFrame = g.draw === g.swap; }
      const counters = r.counters ?? {}, views = [s.bushView, ...s.detailViews];
      // By identity, not name: grown meshes are named differently from the ones they replace.
      log.instancedChildren = {};
      for (const view of views.filter(v => v?.instanceRows)) {
        const owned = new Set([...view.meshes, ...(view.proxyMeshes ?? [])].flat()), copies = new Set(view.visibility?.fullMeshes ?? []);
        const all = []; view.root.traverse(o => { if (o.isInstancedMesh) all.push(o); });
        const extra = all.filter(o => !owned.has(o) && !copies.has(o));
        log.unexpectedMeshes += extra.length;
        log.instancedChildren[view.layerName ?? 'bush'] = { found: all.length, owned: owned.size, copies: copies.size, extra: extra.map(o => o.name).slice(0, 5) };
      }
      return { ...log, pools: window.__poolSummary(), settled: r.scenario.settle?.settled, dt: r.summary.dt,
        modes: { staged: views.map(v => Boolean(v?.sceneryPublicationBudget)), slicing: Boolean(e.drawPreparation?.initialInstanceBudget), culling: s.detailViews.map(v => Boolean(v.visibility)) },
        growths: Object.fromEntries(Object.entries(counters).filter(([k]) => /PoolGrowths$/.test(k))),
        drops: counters.stylizedInstancesDroppedByCapacity ?? null, webgpu: e.terrainView.renderer.backend.isWebGPUBackend === true };
    }));
    await page.screenshot({ path: out.replace('.json', '.png') });
  });
  save(row);
  const grown = row.grown ?? [];
  console.log(JSON.stringify({ ...row, grown: grown.length, lateDraws: grown.filter(g => g.draw !== null && !g.sameFrame).length, neverDrawn: grown.filter(g => g.draw === null).length,
    swapFramesMs: [...new Map(grown.map(g => [g.swap, g.frames?.[2]])).values()].sort((a, b) => b - a).slice(0, 12), pools: undefined, hiddenBy: Object.keys(row.hiddenBy ?? {}).length }));
}
