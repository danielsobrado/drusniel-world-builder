import test from 'node:test';
import assert from 'node:assert/strict';
import { loadOptionalTreeVariants } from '../src/editor/stylized/loadOptionalTreeVariants.js';

const definition = {scene: 'near', authoredLods: {proxy: 'medium', fallback: 'far'}};

test('authored LOD source loading preserves the definition and reports all leases', async () => {
  const loaded = [];
  const [result] = await loadOptionalTreeVariants({definitions: [definition], acquire: async path => ({path}), onLoaded: path => loaded.push(path)});
  assert.equal(result.definition, definition);
  assert.deepEqual(result.authoredLods, {proxy: {path: 'medium'}, fallback: {path: 'far'}});
  assert.deepEqual(loaded, ['near', 'medium', 'far']);
});

test('a missing authored LOD cannot silently disappear from the candidate world', async () => {
  await assert.rejects(loadOptionalTreeVariants({definitions: [definition], acquire: async path => {
    if (path === 'far') throw Error('missing asset');
    return path;
  }}), /Authored tree LOD source failed/);
});
