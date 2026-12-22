import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { acquirePerfRunLock } from '../scripts/perf-run-lock.mjs';
import { GENERATOR_ENTRIES, hashGenerators } from '../scripts/lib/generator-hash.mjs';
import { KEPT_DATABASES, openQaBrowser, qaProfileName, resetQaOrigin } from '../scripts/lib/qa-browser.mjs';

test('the generator hash follows what generators import and read, and nothing else', () => {
  const entry = 'src/editor/world/worldChunk.worker.js';
  const files = { [entry]: "import { a } from './generate.js';", 'src/editor/world/generate.js': "export { n } from '../noise.js';",
    'src/editor/noise.js': 'export const n = 1;', 'src/render/glow.shader.js': 'glow', 'config/world.yaml': 'a: 1', 'docs/x.md': 'x' };
  const hash = overrides => { const all = { ...files, ...overrides }; return hashGenerators(Object.keys(all), name => all[name]); };
  assert.equal(hash({}), hash({ 'src/render/glow.shader.js': 'brighter', 'docs/x.md': 'y' }));
  assert.notEqual(hash({}), hash({ 'src/editor/noise.js': 'export const n = 2;' }), 'an indirect import');
  assert.notEqual(hash({}), hash({ 'config/world.yaml': 'a: 2' }));
  assert.equal(hashGenerators(['docs/x.md'], () => 'x'), null, 'no generators, no claim');
});

test('every generator entry still exists', () => {
  for (const entry of GENERATOR_ENTRIES) assert.ok(existsSync(new URL(`../${entry}`, import.meta.url)), entry);
});

test('each arm, window mode and port has its own profile', () => {
  const base = { url: 'http://127.0.0.1:5271/?qaVisual=1', channel: 'chrome', headless: false };
  const names = [base, { ...base, url: `${base.url}&vegetationResponse=off` }, { ...base, headless: true },
    { ...base, url: 'http://127.0.0.1:5272/?qaVisual=1' }, { ...base, channel: undefined }].map(qaProfileName);
  assert.equal(new Set(names).size, 5);
  assert.equal(qaProfileName(base), names[0]);
});

test('a run starts with only the derived data its own generators made', async () => {
  const storage = () => { const map = new Map(); return { map, getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), clear: () => map.clear() }; };
  const previous = { localStorage: globalThis.localStorage, sessionStorage: globalThis.sessionStorage, indexedDB: globalThis.indexedDB };
  const databases = new Set();
  const local = storage();
  const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  define('localStorage', local); define('sessionStorage', storage());
  define('indexedDB', { databases: async () => [...databases].map(name => ({ name })),
    deleteDatabase: name => { const request = {}; queueMicrotask(() => { databases.delete(name); request.onsuccess(); }); return request; } });
  const reset = guard => resetQaOrigin({ guard, keep: KEPT_DATABASES, guardKey: 'guard' });
  const fill = () => { for (const name of [...KEPT_DATABASES, 'simcity-dnd-world-content']) databases.add(name); local.setItem('settings', 'edited'); };
  try {
    fill();
    assert.deepEqual(await reset('g1'), [], 'data of unknown origin goes');
    assert.equal(databases.size, 0);
    fill();
    assert.deepEqual(await reset('g1'), [...KEPT_DATABASES]);
    assert.deepEqual([...databases], [...KEPT_DATABASES], 'an edited world does not leak into the next run');
    assert.equal(local.getItem('settings'), null);
    assert.deepEqual(await reset('g2'), [], 'a changed generator empties the cache');
    fill();
    assert.deepEqual(await reset(null), [], 'a dev server cannot vouch for its data');
  } finally { for (const [name, value] of Object.entries(previous)) define(name, value); }
});

test('a warm browser reports its state, frees its profile, and gives way to one in use', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'qa-browser-'));
  const server = createServer((_request, response) => { response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify({ frozen: true, sha256: 'a', generatorSha256: 'g1' })); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/?qaVisual=1`;
  const calls = [];
  const page = { route: async () => {}, unroute: async () => {}, goto: async href => calls.push(href), evaluate: async (_fn, options) => { calls.push(options.guard); return ['drusniel-derived-cache']; } };
  const chromium = {
    launch: async () => ({ newPage: async () => 'cold page', close: async () => {} }),
    launchPersistentContext: async directory => { await mkdir(directory, { recursive: true });
      return { pages: () => [page], newPage: async () => page, close: async () => {} }; },
  };
  const profiles = path.join(root, 'tmp', 'qa-profiles');
  try {
    const first = await openQaBrowser(chromium, { url, root });
    assert.equal(first.profile.state, 'new');
    assert.equal(await first.newPage(), page);
    assert.deepEqual(calls, [new URL('/__qaBlank', url).href, 'g1'], 'storage is reset before the app opens it');
    const busy = await openQaBrowser(chromium, { url, root });
    assert.equal(busy.profile.state, 'cold (profile in use)');
    assert.equal(await busy.newPage(), 'cold page');
    await first.close();
    const second = await openQaBrowser(chromium, { url, root });
    assert.equal(second.profile.state, 'warm');
    await second.newPage();
    assert.deepEqual(second.profile.kept, ['drusniel-derived-cache']);
    await second.close();
    assert.equal((await openQaBrowser(chromium, { url, root, warm: false })).profile.state, 'cold');

    for (let i = 0; i < 8; i++) { const old = path.join(profiles, `old-${i}`); await mkdir(old); await utimes(old, new Date(i), new Date(i)); }
    const held = acquirePerfRunLock(path.join(profiles, 'old-0.lock'));
    await (await openQaBrowser(chromium, { url, root })).close();
    const left = (await readdir(profiles, { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => entry.name);
    assert.ok(left.includes('old-0'), 'a profile in use is not removed');
    assert.equal(left.length, 7, 'six kept, and the one in use');
    held();
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  }
});
