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
  const home = fixture.poses.find(p => p.id === 'core-deciduous');
  await prepareVisualPose(page, { ...home, mode: 'fly' }, { timeoutMs: 300000 });
  const inventory = await page.evaluate(() => {
    const surface = window.__editor.stylizedSurface;
    const { assets } = surface.config;
    const residency = surface.variantResidency;
    if (!residency) throw new Error('Variant residency unavailable');
    // Keep every donor resident only for this disposable capture page.
    const pin = residency.pinnedKeysForLayer.bind(residency);
    const layers = new Set(['bushes', 'groundDetails', 'tropicalKit']);
    for (const layer of residency.layers) if (layers.has(layer.id)) layer.eligibleTileIds = null;
    residency.pinnedKeysForLayer = (layer, ids) => layers.has(layer.id)
      ? new Set(layer.definitions.map(d => d.id ?? d.scene)) : pin(layer, ids);
    residency.rescan();
    return [assets.bushVariants, assets.groundDetailVariants, assets.tropicalKitVariants]
      .flatMap(layer => layer ?? [])
      .filter(v => v.scene && !['rigid','grass-tuft'].includes(v.motion) && v.sway !== false
        && (!v.materialRoles || Object.values(v.materialRoles).some(role => ['auto', 'leaf', 'foliage'].includes(role))))
      .map(v => v.scene);
  });
  inventory.forEach(id => expected.add(id));
  await page.waitForFunction(() => window.__editor.stylizedSurface.variantResidency.getPreparationStatus().pending === 0,
    null, { timeout: 600000, polling: 500 });
  const errors = await page.evaluate(() => window.__editor.stylizedSurface.variantResidency.getPreparationStatus().errors);
  if (errors?.length) throw new Error('Failed to load variant donors ' + JSON.stringify(errors));
  await page.exposeFunction('saveFoliageInput', async (raw, alpha) => {
    const source = JSON.parse(raw), hash = digest(raw);
    if (parts.has(source.key) && parts.get(source.key).hash !== hash) throw new Error('Ambiguous key ' + source.key);
    const item = { key: source.key, hash, provenance: source.source, prototypeHash: source.prototypeHash };
    await writeFile(output(hash + '.json'), raw);
    if (alpha) {
      const data = Buffer.from(alpha.data, 'base64');
      await writeFile(output(hash + '.alpha'), data);
      item.texture = { width: alpha.width, height: alpha.height, flipY: alpha.flipY, hash: digest(data) };
    }
    parts.set(item.key, item);
    found.add(source.source);
  });
  await page.evaluate(async () => {
    const { sourceData, foliageSources, prototypeDigest, mixedLeafTriangles } = await import('/src/editor/stylized/forest/closeSource.js');
    const surface = window.__editor.stylizedSurface;
    const seen = new Set();
    for (const row of foliageSources(surface)) {
      if (seen.has(row.key)) throw new Error('Duplicate foliage key ' + row.key);
      const map = row.part.material.map;
      const source = sourceData(row);
      let readable;
      const needsImage = source.cut > 0 || source.role === 'auto';
      if (map?.isCompressedTexture && needsImage) {
        const { decompress } = await import('/node_modules/three/examples/jsm/utils/WebGPUTextureUtils.js');
        readable = await decompress(map);
      }
      const image = readable?.image ?? map?.image;
      let alpha = null;
      if (image && needsImage && (image instanceof ImageBitmap || image instanceof HTMLImageElement || image instanceof HTMLCanvasElement || image instanceof OffscreenCanvas)) {
        const { width, height } = image;
        const canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0,0,width,height).data;
        if (source.role === 'auto') source.leafTriangles = mixedLeafTriangles(source, pixels, width, height, map.flipY);
        let bytes = '';
        for (let i = 3; i < pixels.length; i += 4) bytes += String.fromCharCode(pixels[i]);
        alpha = { width, height, flipY: map.flipY, data: btoa(bytes) };
      }
      readable?.dispose();
      await window.saveFoliageInput(JSON.stringify({ ...source, prototypeHash: await prototypeDigest(row) }), alpha);
      seen.add(row.key);
    }
  });
  const missing = [...expected].filter(id => !found.has(id)).sort();
  const sorted = [...parts.values()].sort((a,b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  await writeFile(output('inventory.json'), JSON.stringify({ version: PACK_VERSION, parts: sorted, missing }, null, 2));
  if (!sorted.length || missing.length) throw new Error('Incomplete inventory. Check inventory.json');
} finally {
  await browser?.close();
  await release();
}
