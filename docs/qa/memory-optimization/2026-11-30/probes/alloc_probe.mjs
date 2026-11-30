// Live GPU storage bytes by construction site, plus instance-buffer fill. node alloc_probe.mjs <repo> <out.json>
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const [repo, out] = process.argv.slice(2);
const mod = await import(pathToFileURL(createRequire(`${repo}/package.json`).resolve('playwright')).href);
const { chromium } = mod.default ?? mod;
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default'] });
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  let hits = 0, ctor = 0;
  await page.route(/\.vite\/deps\/.*\.js/, async route => {
    const response = await route.fetch();
    let body = await response.text();
    body = body.replace(/_createAttribute\(attribute, type\) \{/, m => { hits++; return `${m} (globalThis.__gpuAttributes ??= []).push(new WeakRef(attribute));`; });
    body = body.replace(/this\.(isStorageBufferAttribute|isStorageInstancedBufferAttribute) = true;/g,
      m => { ctor++; return `${m} Error.stackTraceLimit = 30; this.__stack = new Error().stack;`; });
    await route.fulfill({ response, body });
  });
  await page.goto('http://localhost:5174/', { timeout: 120000 }).catch(() => {});
  const ready = '(!document.querySelector(".loading-overlay") || document.querySelector(".loading-overlay").hidden === true)';
  await page.waitForFunction(`window.__editor?.terrainView?.renderer?.info && ${ready}`, null, { timeout: 300000, polling: 500 });
  await page.waitForTimeout(60000);
  const result = await page.evaluate(() => {
    const { terrainView } = window.__editor, info = terrainView.renderer.info;
    const sites = {}, seen = new Set(), backing = new Set();
    for (const ref of globalThis.__gpuAttributes ?? []) {
      const a = ref.deref(), record = a && info.memoryMap.get(a);
      if (!a || seen.has(a) || !record?.type?.startsWith('storage')) continue;
      seen.add(a);
      const frames = (a.__stack ?? 'no stack').split('\n').filter(l => l.includes('/src/'))
        .slice(0, 3).map(l => l.replace(/.*\/src\//, '').replace(/\?[^:)]*/, '').replace(')', ''));
      const key = frames.join(' < ') || 'three only';
      const s = sites[key] ??= { count: 0, bytes: 0, arrayBytes: 0, name: a.name || '' };
      s.count++; s.bytes += record.size;
      if (a.array && !backing.has(a.array.buffer)) { backing.add(a.array.buffer); s.arrayBytes += a.array.buffer.byteLength; }
    }
    const meshes = {};
    terrainView.scene.traverse(o => {
      if (!o.isInstancedMesh) return;
      const key = (o.name || o.parent?.name || 'unnamed').replace(/\d+/g, '#');
      const m = meshes[key] ??= { meshes: 0, capacity: 0, drawn: 0, bytes: 0, storage: o.instanceMatrix.isStorageInstancedBufferAttribute === true };
      m.meshes++; m.capacity += o.instanceMatrix.count; m.drawn += Math.min(o.count, o.instanceMatrix.count); m.bytes += o.instanceMatrix.array.byteLength;
    });
    const top = (o, n) => Object.entries(o).sort((a, b) => b[1].bytes - a[1].bytes).slice(0, n)
      .map(([k, v]) => ({ key: k, ...v, MiB: +(v.bytes / 2 ** 20).toFixed(1), bytes: undefined }));
    return { storageMiB: +(info.memory.storageAttributesSize / 2 ** 20).toFixed(1), attributed: seen.size,
      sites: top(sites, 20), meshes: top(meshes, 25) };
  });
  writeFileSync(out, JSON.stringify({ hits, ctor, ...result }, null, 1));
  console.log('patched', hits, ctor, 'storage MiB', result.storageMiB, 'attributed', result.attributed);
  for (const s of result.sites) console.log(`${s.MiB} MiB x${s.count} cpu ${(s.arrayBytes / 2 ** 20).toFixed(1)} ${s.name} | ${s.key}`);
  console.log('--- instanced meshes (capacity / drawn)');
  for (const m of result.meshes) console.log(`${m.MiB} MiB x${m.meshes} ${m.capacity}/${m.drawn} storage=${m.storage} ${m.key}`);
} finally { await browser.close(); }
