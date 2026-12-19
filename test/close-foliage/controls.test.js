import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { resolveCloseFoliage, parseCloseFoliage } from '../../src/editor/stylized/forest/closeFoliageSettings.js';

const source = load(readFileSync('editor.config.yaml', 'utf8')).stylizedSurface.closeFoliage;
test('selectors preserve historical arms and reject invalid controls', () => {
  const select = q => resolveCloseFoliage(source, '?qaVisual=1&' + q, true, false).effects;
  assert.equal(Object.values(select('vegetationResponse=off')).some(Boolean), false);
  assert.equal(Object.values(select('closeFoliage=3')).filter(Boolean).length, 3);
  assert.equal(select('closeFoliageOmit=edge').edge, false);
  assert.throws(() => select('closeFoliage=3&closeFoliageOmit=edge'));
  assert.throws(() => select('closeFoliage=7'));
  assert.throws(() => parseCloseFoliage({ ...source, extra: true }));
  assert.throws(() => parseCloseFoliage({ ...source, budget: { ...source.budget, pendingReads: -1 } }));
  assert.throws(() => parseCloseFoliage({ ...source, normals: { ...source.normals, atlas: [1, 0, 0, 0] } }));
});
