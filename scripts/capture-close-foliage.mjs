import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import path from 'node:path';
import { chromium } from 'playwright';
import { qaBrowserLaunchOptions } from './lib/perf-environment.mjs';
import { waitForPerfRunLock } from './perf-run-lock.mjs';
import { prepareVisualPose } from './lib/world-visual-prepare-pose.mjs';
import { digest } from './lib/close-foliage/packing.mjs';
import { PACK_VERSION } from '../src/editor/stylized/forest/closeFoliageSettings.js';

const { values } = parseArgs({ options: {
  url: { type: 'string', default: 'http://127.0.0.1:5173' },
  out: { type: 'string', default: 'tmp/close-foliage/sources' },
} });
const url = new URL('/?qaVisual=1&closeFoliage=0', values.url);
if (!['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('A local checkout is required');
const fixture = JSON.parse(await readFile('scripts/fixtures/environment-look-shots.json', 'utf8'));
const parts = new Map(), expected = new Set(), found = new Set();
const output = file => path.join(values.out, file);
await mkdir(values.out, { recursive: true });
const release = await waitForPerfRunLock(path.resolve('tmp', 'perf-browser-' + process.platform + '.lock'));
let browser;
try {
  browser = await chromium.launch({ headless: false, ...qaBrowserLaunchOptions() });
  const page = await browser.newPage();
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 600000 });
  await page.waitForFunction(() => !!window.__worldVisualQa, null, { timeout: 600000 });
  const inventory = await page.evaluate(() => {
    const surface = window.__editor.stylizedSurface;
    const { assets } = surface.config;
    return [assets.bushVariants, assets.groundDetailVariants, assets.tropicalKitVariants]
      .flatMap(layer => layer ?? [])
      .filter(v => v.scene && v.motion !== 'rigid' && v.sway !== false).map(v => v.scene);
  });
  inventory.forEach(id => expected.add(id));
  await page.exposeFunction('saveFoliageInput', async (raw, alpha) => {
    const source = JSON.parse(raw), hash = digest(raw);
    if (parts.has(source.key) && parts.get(source.key).hash !== hash) throw new Error('Ambiguous key ' + source.key);
    const item = { key: source.key, hash, provenance: source.source };
    await writeFile(output(hash + '.json'), raw);
    if (alpha) {
      const data = Buffer.from(alpha.data, 'base64');
      await writeFile(output(hash + '.alpha'), data);
      item.texture = { width: alpha.width, height: alpha.height, flipY: alpha.flipY, hash: digest(data) };
    }
    parts.set(item.key, item);
    found.add(source.source);
  });
  for (const pose of fixture.poses.filter(p => p.world === 'procedural' && !p.burgId && Number.isFinite(p.x))) {
    await prepareVisualPose(page, { ...pose, mode: 'fly', heightAboveGround: 1.7 }, { timeoutMs: 300000 });
    await page.evaluate(async () => {
      const { sourceData, foliageSources } = await import('/src/editor/stylized/forest/closeSource.js');
      const surface = window.__editor.stylizedSurface;
      const seen = window.__capturedFoliage ??= new Set();
      for (const row of foliageSources(surface)) {
        if (seen.has(row.key)) continue;
        const map = row.part.material.map, image = map?.image;
        let alpha = null;
        if (image && row.part.material.alphaTest > 0 && (image instanceof ImageBitmap || image instanceof HTMLImageElement || image instanceof HTMLCanvasElement)) {
          const { width, height } = image;
          const canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext('2d');
          ctx.drawImage(image, 0, 0);
          const pixels = ctx.getImageData(0,0,width,height).data;
          let bytes = '';
          for (let i = 3; i < pixels.length; i += 4) bytes += String.fromCharCode(pixels[i]);
          alpha = { width, height, flipY: map.flipY, data: btoa(bytes) };
        }
        await window.saveFoliageInput(JSON.stringify(sourceData(row)), alpha);
        seen.add(row.key);
      }
    });
  }
  const missing = [...expected].filter(id => !found.has(id)).sort();
  const sorted = [...parts.values()].sort((a,b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  await writeFile(output('inventory.json'), JSON.stringify({ version: PACK_VERSION, parts: sorted, missing }, null, 2));
  if (!sorted.length || missing.length) throw new Error('Incomplete inventory. Check inventory.json');
} finally {
  await browser?.close();
  await release();
}
