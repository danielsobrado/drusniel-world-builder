import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { contentLibraryPlugin } from '../scripts/content-library-plugin.mjs';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'content-library-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  for (const name of ['maps', 'settings']) {
    await fs.mkdir(path.join(root, name));
    await fs.writeFile(path.join(root, name, 'manifest.json'), JSON.stringify({ [name]: [] }));
  }
  const emitted = [];
  const context = {
    emitFile: asset => emitted.push(asset.fileName),
    error: message => { throw new Error(message); },
  };
  return { root, emitted, build: () => contentLibraryPlugin(root).generateBundle.call(context) };
}

test('content build rejects a missing referenced map', async t => {
  const { root, build } = await fixture(t);
  await fs.writeFile(path.join(root, 'maps/manifest.json'), JSON.stringify({ maps: [{ url: 'missing.json' }] }));
  await assert.rejects(build(), /maps\/missing.json.*missing or unreadable/);
});

test('content build rejects malformed manifest JSON', async t => {
  const { root, build } = await fixture(t);
  await fs.writeFile(path.join(root, 'maps/manifest.json'), '{');
  await assert.rejects(build(), /manifest.*not valid JSON/);
});

test('content build rejects malformed referenced settings JSON', async t => {
  const { root, build } = await fixture(t);
  await fs.writeFile(path.join(root, 'settings/manifest.json'), JSON.stringify({ settings: [{ url: 'broken.json' }] }));
  await fs.writeFile(path.join(root, 'settings/broken.json'), '{');
  await assert.rejects(build(), /Settings document.*not valid JSON/);
});

test('content build emits a map referenced transitively by settings', async t => {
  const { root, build, emitted } = await fixture(t);
  await fs.writeFile(path.join(root, 'settings/manifest.json'), JSON.stringify({ settings: [{ url: 'world.json' }] }));
  await fs.writeFile(path.join(root, 'settings/world.json'), JSON.stringify({ map: { url: '../maps/world.json' } }));
  await fs.writeFile(path.join(root, 'maps/world.json'), '{}');
  await build();
  assert.deepEqual(emitted.sort(), ['maps/manifest.json', 'maps/world.json', 'settings/manifest.json', 'settings/world.json']);
});
