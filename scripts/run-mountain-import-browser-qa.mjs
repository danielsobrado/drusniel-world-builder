import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const option = (flag, fallback) => {
  const index = process.argv.indexOf(flag);
  return index < 0 ? fallback : process.argv[index + 1];
};
const url = new URL('/__mountain-import-qa', option('--url', 'http://localhost:5173'));
const map = option('--map', '/maps/Astalor%20Full%202026-07-23-20-37.json');
const output = path.resolve(option('--out', 'tmp/mountain-import-browser-qa.json'));
const key = `qa-mountain-${randomUUID()}`;
const report = { passed: false, map, checks: {}, errors: [] };
let browser;
try {
  browser = await chromium.launch({ headless: !process.argv.includes('--headed') });
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on('pageerror', (error) => report.errors.push(error.message));
  await page.route(url.href, (route) => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><title>Mountain import QA</title>',
  }));
  await page.goto(url.href);
  const imported = await page.evaluate(async ({ map, key }) => {
    const { loadEditorConfig } = await import('/src/config/loadEditorConfig.js');
    const { AzgaarImportWorkerClient } = await import('/src/editor/import/AzgaarImportWorkerClient.js');
    const { saveToBrowser } = await import('/src/editor/storage.js');
    const { createWorldGenerator } = await import('/src/editor/world/WorldGeneratorFactory.js');
    const { createTerrainWorkerBaseTerrain } = await import('/src/editor/world/TerrainWorkerBaseTerrain.js');
    const response = await fetch(map);
    if (!response.ok) throw new Error(`Map fetch failed: ${response.status}.`);
    const original = await response.json();
    const config = loadEditorConfig();
    const worker = new AzgaarImportWorkerClient();
    try {
      if (!worker.worker) throw new Error('Real module worker is required for acceptance.');
      const measure = async (options) => {
        const start = performance.now();
        const world = await worker.convert(original, config, options);
        return { world, elapsedMs: performance.now() - start };
      };
      const baseline = await measure({ prepareMountainMorphology: false });
      const first = await measure({ prepareMountainMorphology: true });
      const repeat = await measure({ prepareMountainMorphology: true });
      const source = first.world.world.baseTerrain;
      const tiles = source.regionalMorphology;
      if (!tiles?.length) throw new Error('No prepared regions returned by the import worker.');
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      for (const name of ['source', 'atlas', 'physical', 'bounds', 'terrain', 'biomes', 'rivers', 'routes', 'lakes', 'settlements']) {
        if (!same(source[name], baseline.world.world.baseTerrain[name])) {
          throw new Error(`Canonical geography changed: ${name}.`);
        }
      }
      if (!same(tiles, repeat.world.world.baseTerrain.regionalMorphology)) {
        throw new Error('Repeated import produced different prepared fields.');
      }
      const metadata = first.world.world.generator;
      const main = createWorldGenerator(metadata, source);
      const compact = createWorldGenerator(metadata, createTerrainWorkerBaseTerrain(source));
      const metersPerCell = source.physical.widthMeters / source.bounds.widthCells;
      const samples = [];
      for (const tile of tiles) {
        for (const fx of [0.25, 0.5, 0.75]) {
          for (const fz of [0.25, 0.5, 0.75]) {
            const x = (tile.originX + (tile.width - 1) * tile.spacingMeters * fx) / metersPerCell;
            const z = (tile.originZ + (tile.height - 1) * tile.spacingMeters * fz) / metersPerCell;
            const a = { ...main.sampleRegionalMorphology(x, z) };
            const b = { ...compact.sampleRegionalMorphology(x, z) };
            if (!a.valid || !same(a, b)) throw new Error('Main/compact source morphology mismatch.');
            const height = main.sampleTerrainHeight(x, z);
            if (!Number.isFinite(height) || height !== compact.sampleTerrainHeight(x, z)) {
              throw new Error(`Main/compact terrain mismatch at ${x},${z}.`);
            }
            samples.push({ x, z, morphology: a, height });
          }
        }
      }
      await saveToBrowser(key, first.world);
      return { regionCount: tiles.length, tileKeys: tiles.map((tile) => tile.cacheKey), samples,
        timingsMs: { baseline: baseline.elapsedMs, first: first.elapsedMs, repeat: repeat.elapsedMs },
        canonicalGeographyPreserved: true };
    } finally {
      worker.dispose();
    }
  }, { map, key });
  report.import = imported;
  report.checks.realWorkerRepeatAndCanonicalGeography = true;
  report.checks.compactSourceParity = true;
  await page.reload();
  const restored = await page.evaluate(async ({ key, imported }) => {
    const { loadFromBrowser, deleteFromBrowser } = await import('/src/editor/storage.js');
    const { createWorldGenerator } = await import('/src/editor/world/WorldGeneratorFactory.js');
    const world = await loadFromBrowser(key);
    if (!world) throw new Error('Prepared world did not survive reload.');
    const source = world.world.baseTerrain;
    const generator = createWorldGenerator(world.world.generator, source);
    for (const sample of imported.samples) {
      if (JSON.stringify(generator.sampleRegionalMorphology(sample.x, sample.z)) !== JSON.stringify(sample.morphology)
          || generator.sampleTerrainHeight(sample.x, sample.z) !== sample.height) {
        throw new Error('Prepared terrain changed after save/reload.');
      }
    }
    await deleteFromBrowser(key);
    return source.regionalMorphology.map((tile) => tile.cacheKey);
  }, { key, imported });
  assert.deepEqual(restored, imported.tileKeys);
  report.checks.savedWorldReloadParity = true;
  assert.deepEqual(report.errors, []);
  report.passed = true;
} catch (error) {
  report.failure = error.message;
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(report, null, 2));
  console.info(JSON.stringify(report, null, 2));
}
