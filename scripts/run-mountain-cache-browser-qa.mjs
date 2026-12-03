import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const option = (flag, fallback) => {
  const index = process.argv.indexOf(flag);
  return index < 0 ? fallback : process.argv[index + 1];
};
const url = new URL('/__mountain-cache-qa', option('--url', 'http://localhost:5173'));
const output = path.resolve(option('--out', 'tmp/mountain-cache-browser-qa.json'));
const databaseName = `mountain-qa-${randomUUID()}`;
const report = { passed: false, checks: {}, errors: [] };
let browser;
try {
  browser = await chromium.launch({ headless: !process.argv.includes('--headed') });
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on('pageerror', (error) => report.errors.push(error.message));
  await page.route(url.href, (route) => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><title>Mountain cache QA</title>',
  }));
  await page.goto(url.href);
  await page.evaluate(async (databaseName) => {
    const { IndexedDbMorphologyStore } = await import('/src/editor/world/mountains/IndexedDbMorphologyStore.js');
    const { PreparedMorphologyCache } = await import('/src/editor/world/mountains/PreparedMorphologyCache.js');
    const { encodeRegionalMorphologyTile, MORPHOLOGY_FIELDS } = await import('/src/editor/world/mountains/RegionalMorphologyCodec.js');
    const cache = new PreparedMorphologyCache(new IndexedDbMorphologyStore({ databaseName, maxEntries: 2 }));
    try {
      for (const key of ['a', 'b', 'c']) {
        const tile = encodeRegionalMorphologyTile({
          originX: 0, originZ: 0, width: 2, height: 2, spacingMeters: 32, generatorVersion: 4,
          cacheKey: key, ...Object.fromEntries(MORPHOLOGY_FIELDS.map((name) => [name, Float32Array.of(1, 2, 3, 4)])),
        });
        await cache.write(tile);
        // Distinct timestamps for deterministic LRU admission.
        await new Promise((resolve) => setTimeout(resolve, 20));
        if (key === 'b' && !(await cache.read('a'))) throw new Error('Could not read cached tile.');
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    } finally {
      cache.dispose();
    }
  }, databaseName);
  report.checks.initialWrites = true;
  await page.reload();
  const result = await page.evaluate(async (databaseName) => {
    const { IndexedDbMorphologyStore } = await import('/src/editor/world/mountains/IndexedDbMorphologyStore.js');
    const { PreparedMorphologyCache } = await import('/src/editor/world/mountains/PreparedMorphologyCache.js');
    const { decodeRegionalMorphologyTile } = await import('/src/editor/world/mountains/RegionalMorphologyCodec.js');
    const store = new IndexedDbMorphologyStore({ databaseName, maxEntries: 2 });
    const cache = new PreparedMorphologyCache(store, { logger: { warn() {} } });
    try {
      const a = await cache.read('a');
      const b = await cache.read('b');
      const c = await cache.read('c');
      if (!a || !c) throw new Error('Expected retained LRU entries.');
      const fields = decodeRegionalMorphologyTile(c);
      await store.put('c', { tile: { ...c, originX: 999 }, digest: 'corrupt' });
      const corrupt = await cache.read('c');
      return { a: a.cacheKey, b, c: c.cacheKey, elevation: Array.from(fields.elevation), corrupt };
    } finally {
      cache.dispose();
    }
  }, databaseName);
  assert.deepEqual(result, { a: 'a', b: null, c: 'c', elevation: [1, 2, 3, 4], corrupt: null });
  report.checks.reloadLruAndChecksum = true;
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
