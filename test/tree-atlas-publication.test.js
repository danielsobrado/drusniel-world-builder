import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { publishTreeAtlases } from '../scripts/lib/publish-tree-atlases.mjs';

test('tree atlas publication keeps the last validated set when a replacement fails', async t => {
  const root = await mkdtemp(join(tmpdir(), 'atlas-publication-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const destination = join(root, 'trees');
  const publish = value => publishTreeAtlases(destination, directory =>
    writeFile(join(directory, 'manifest.json'), value));
  await publish('original');
  const current = () => readFile(join(destination, 'manifest.json'), 'utf8');

  await assert.rejects(publishTreeAtlases(destination, async directory => {
    await writeFile(join(directory, 'partial.png'), 'partial');
    assert.equal(await current(), 'original');
    throw new Error('validation failed');
  }), /validation failed/);
  assert.equal(await current(), 'original');

  // Simulate a failed final rename, after validation but before the swap completes.
  await assert.rejects(publishTreeAtlases(destination, directory =>
    rename(directory, join(root, 'unavailable-candidate'))), { code: 'ENOENT' });
  assert.equal(await current(), 'original');

  await publish('replacement');
  assert.equal(await current(), 'replacement');
  assert.deepEqual((await readdir(root)).sort(), ['trees', 'unavailable-candidate']);
});
