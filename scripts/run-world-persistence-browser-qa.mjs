import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const option = (flag, fallback) => {
  const index = process.argv.indexOf(flag);
  return index < 0 ? fallback : process.argv[index + 1];
};
const url = new URL('/__world-persistence-qa', option('--url', 'http://localhost:5173'));
const output = path.resolve(option('--out', 'tmp/world-persistence-browser-qa.json'));
const key = `qa-world-${randomUUID()}`;
const browser = await chromium.launch({ headless: !process.argv.includes('--headed') });
const report = { passed: false, checks: {}, errors: [] };
try {
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  page.on('pageerror', error => report.errors.push(error.message));
  await page.route(url.href, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>World persistence QA</title>' }));
  await page.goto(url.href);
  const expected = await page.evaluate(async key => {
    const { saveToBrowser, loadFromBrowser, deleteFromBrowser } = await import('/src/editor/storage.js');
    const document = { version: 6, world: { seed: 42 }, chunks: Array.from({ length: 2048 },
      (_, x) => ({ x, z: -x, tiles: [[0, 4]], heights: [[1, x / 7]] })) };
    const initial = saveToBrowser(key, document);
    document.chunks[0].tiles[0][1] = 7;
    await initial;
    if ((await loadFromBrowser(key)).chunks[0].tiles[0][1] !== 4) throw new Error('Save lost its invocation snapshot.');
    const newer = saveToBrowser(key, document);
    const deleting = deleteFromBrowser(key);
    const final = saveToBrowser(key, { ...document, label: 'latest' });
    await Promise.all([newer, deleting, final]);
    return { ...document, label: 'latest' };
  }, key);
  report.checks.snapshotAndMutationOrder = true;
  await page.reload();
  const restored = await page.evaluate(async key => {
    const { loadFromBrowser } = await import('/src/editor/storage.js');
    return { document: await loadFromBrowser(key), hasFallback: localStorage.getItem(key) !== null };
  }, key);
  assert.deepEqual(restored.document, expected);
  assert.equal(restored.hasFallback, false, 'IndexedDB must persist the document without fallback.');
  report.checks.indexedDbReload = true;
  const downloading = page.waitForEvent('download', { timeout: 60000 });
  const [, download] = await Promise.all([
    page.evaluate(async document => {
      const { exportMap } = await import('/src/editor/storage.js');
      await exportMap(document);
    }, expected),
    downloading,
  ]);
  assert.match(download.suggestedFilename(), /^simcity-dnd-world-\d+\.json$/);
  const bytes = await readFile(await download.path(), 'utf8');
  assert.equal(bytes, JSON.stringify(expected));
  report.checks.workerExportExactBytes = true;
  report.exportBytes = Buffer.byteLength(bytes);
  const remaining = await page.evaluate(async key => {
    const { deleteFromBrowser, loadFromBrowser } = await import('/src/editor/storage.js');
    await deleteFromBrowser(key);
    return await loadFromBrowser(key);
  }, key);
  assert.equal(remaining, null);
  report.checks.delete = true;
  assert.deepEqual(report.errors, []);
  report.passed = true;
} catch (error) {
  report.failure = error.message;
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
