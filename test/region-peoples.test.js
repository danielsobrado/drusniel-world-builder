import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { resolvePlaceIdentity } from '../src/worldIdentity/PlaceIdentityResolver.js';
import { LORE_REALM_CATALOG } from '../src/worldIdentity/VisualIdentityCatalog.js';

const { regions } = yaml.load(readFileSync('config/region-peoples.yaml', 'utf8'));

test('the game places every region where region-peoples.yaml says it is', () => {
  assert.deepEqual(Object.keys(regions).sort(), Object.keys(LORE_REALM_CATALOG).sort());
  for (const [region, { setting }] of Object.entries(regions)) {
    const { geography } = resolvePlaceIdentity({ id: 1, name: 'Town', population: 5, loreRealm: region });
    assert.equal(geography.isUnderground, setting === 'underground', region);
    if (setting === 'canopy') assert.ok(geography.isForest, region);
  }
});

test('each region lists its own people first', () => {
  for (const [region, { towns }] of Object.entries(regions)) {
    assert.ok(LORE_REALM_CATALOG[region].primaryCultures.includes(Object.keys(towns)[0]), region);
  }
});
