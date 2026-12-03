import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, validateConfig } from '../scripts/lib/ez-tree/config.mjs';

test('candidate configuration accepts the locked recipes', async () => {
  const config = await loadConfig();
  assert.equal(config.recipes.length, 3);
  assert.equal(config.lods.length, 3);
});

test('candidate configuration rejects unsafe paths, seeds and duplicate IDs', async () => {
  const config = await loadConfig();
  for (const mutate of [
    c => { c.recipes[0].leaf = 'public/assets/../outside.png'; },
    c => { c.recipes[0].seeds = [-1]; },
    c => { c.recipes[1].id = c.recipes[0].id; },
    c => { c.lods[1].detail.leafStride = 0; },
  ]) {
    const invalid = structuredClone(config);
    mutate(invalid);
    assert.throws(() => validateConfig(invalid));
  }
});
