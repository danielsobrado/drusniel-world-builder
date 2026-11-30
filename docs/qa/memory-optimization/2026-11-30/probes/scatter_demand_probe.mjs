// Peak instances requested from every scatter pool, per prototype, against what the pools reserve.
// Requests come from the published rows, so neither capacity nor culling can hide them.
// node scatter_demand_probe.mjs <repo> <port> <out.json> [only,comma,separated]
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const [repo, port, out, only] = process.argv.slice(2);
const mod = await import(pathToFileURL(createRequire(`${repo}/package.json`).resolve('playwright')).href);
const { chromium } = mod.default ?? mod;
const shots = JSON.parse(readFileSync(`${repo}/docs/qa/visual-audit-2026-10-13/procedural-captures.json`)).shots;
const route = (name, x, z, fast = false) => ({ name, x, z, fast });
const biome = id => shots.find(shot => shot.id === id);
const ROUTES = [route('start', 0, 0), ...shots.map(shot => route(`biome-${shot.id}`, shot.x, shot.z)),
  ...[6, 7, 8].map(id => route(`biome-${id}-fast`, biome(id).x, biome(id).z, true))]
  .filter(({ name }) => !only || only.split(',').includes(name));
const source = (await (await fetch(`http://localhost:${port}/__worldVisualSource`)).json()).sourceSha;
const result = { source, rows: [] };
console.log('source', source);

for (const { name, x, z, fast } of ROUTES) {
  const row = { name, x, z, fast, errors: [] };
  const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default'] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    page.on('pageerror', error => row.errors.push(error.message));
    await page.addInitScript(() => {
      const probe = window.__scatter = { samples: 0, boosted: 0, distance: 0, tiles: {}, peak: {} };
      let last = null;
      window.__scatterPools = () => {
        const surface = window.__editor?.stylizedSurface;
        const views = surface ? [['bush', surface.bushView], ['rock', surface.rockView],
          ...(surface.detailViews ?? []).map(view => [view.layerName, view])] : [];
        return views.filter(([, view]) => view?.instanceRows).flatMap(([layer, view]) => [
          [`${layer}-near`, 'near', view, view.meshes], [`${layer}-proxy`, 'proxy', view, view.proxyMeshes ?? []],
        ].filter(([, , , meshes]) => meshes.length));
      };
      setInterval(() => {
        const editor = window.__editor, qa = window.__perfQa;
        if (!editor?.stylizedSurface) return;
        probe.samples++;
        for (const [key, band, view] of window.__scatterPools()) {
          const peak = probe.peak[key] ??= {};
          view.instanceRows.storage.forEach((storage, index) => {
            const requested = storage?.buckets[band].length ?? 0;
            if (requested > (peak[index] ?? 0)) peak[index] = requested;
          });
        }
        if (qa?.status !== 'running') return;
        const state = editor.playerController?.state, origin = editor.terrainView.floatingOrigin.getState();
        if (!state) return;
        const at = { x: state.x + origin.x, z: state.z + origin.z };
        if (last) probe.distance += Math.hypot(at.x - last.x, at.z - last.z);
        last = at;
        if (editor.playerController.speedMode?.active) probe.boosted++;
        const size = editor.terrainView.worldStore.tileSize;
        const tile = editor.terrainView.tileMap?.get(Math.floor(at.x / size), Math.floor(-at.z / size));
        probe.tiles[tile] = (probe.tiles[tile] ?? 0) + 1;
      }, 50);
    });
    const query = new URLSearchParams({ qa: 'chunk-cross', x, z, duration: 20, warmup: 8, settle: 1, download: 0, autostart: 1, speed: 'run',
      ...(fast ? { explorationBoost: 1 } : {}) });
    await page.goto(`http://localhost:${port}/?${query}`, { timeout: 180000 }).catch(() => {});
    await page.waitForFunction(() => window.__perfQa?.status === 'done', null, { timeout: 480000, polling: 500 });
    Object.assign(row, await page.evaluate(() => {
      const report = window.__perfQa.getReport(), pools = {};
      for (const [key, , , meshes] of window.__scatterPools()) {
        const pool = pools[key] = { prototypes: meshes.length, meshes: 0, capacities: [], matrixBytes: 0, instanceBytes: 0 };
        pool.capacities = [...new Set(meshes.flat().map(mesh => mesh.instanceMatrix.count))];
        for (const mesh of meshes.flat()) {
          pool.meshes++;
          pool.matrixBytes += mesh.instanceMatrix.array.byteLength;
          pool.instanceBytes += mesh.instanceMatrix.array.byteLength;
          for (const attribute of Object.values(mesh.geometry.attributes)) {
            if (attribute.isInstancedBufferAttribute) pool.instanceBytes += attribute.array.byteLength;
          }
        }
      }
      return { ...window.__scatter, distance: Math.round(window.__scatter.distance), pools, settled: report.scenario.settle?.settled,
        dropped: report.counters?.stylizedInstancesDroppedByCapacity ?? null };
    }));
  } catch (error) { row.failed = String(error).slice(0, 300); } finally { await browser.close(); }
  result.rows.push(row); writeFileSync(out, JSON.stringify(result, null, 1));
  const peaks = Object.entries(row.peak ?? {}).map(([key, peak]) => `${key}=${Math.max(0, ...Object.values(peak))}`).join(' ');
  console.log(name, 'tiles', JSON.stringify(row.tiles), 'distance', row.distance, `boost ${row.boosted}/${row.samples}`,
    'settled', row.settled, 'dropped', row.dropped, 'errors', row.errors.length, row.failed ?? '', '|', peaks);
}
