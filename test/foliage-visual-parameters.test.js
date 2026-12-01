import test from 'node:test';
import assert from 'node:assert/strict';
import { FOLIAGE_VISUAL_KEYS, normalizeFoliageVisualOverride } from '../src/editor/stylized/forest/FoliageVisualParameters.js';

test('all omitted optical controls default to identity without inheriting previous variants', () => {
  const baseline = normalizeFoliageVisualOverride({});
  assert.equal(Object.keys(baseline).length, FOLIAGE_VISUAL_KEYS.length);
  assert.ok(Object.values(baseline).every(value => value === 1));
  const crown = normalizeFoliageVisualOverride({ crownFill: 1.5, crownBounce: 0 });
  const under = normalizeFoliageVisualOverride({ understoryFill: 0.8 });
  assert.equal(crown.crownFill, 1.5);
  assert.equal(crown.crownBounce, 0);
  assert.equal(under.crownFill, 1);
  assert.equal(under.understoryFill, 0.8);
  assert.equal(normalizeFoliageVisualOverride(null), null);
});

test('all supported keys have bounded finite numeric values', () => {
  for (const key of FOLIAGE_VISUAL_KEYS) {
    for (const value of [0, 2]) assert.equal(normalizeFoliageVisualOverride({ [key]: value })[key], value);
    for (const value of [-0.1, 2.1, NaN, Infinity, '1', null]) {
      assert.throws(() => normalizeFoliageVisualOverride({ [key]: value }));
    }
  }
  for (const value of [[], new Date(), { bogus: 1 }, JSON.parse('{"__proto__":1}')]) {
    assert.throws(() => normalizeFoliageVisualOverride(value));
  }
});
