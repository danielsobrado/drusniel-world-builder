import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { moduleText, regionBuildings } from '../scripts/generate-region-peoples.mjs';
import { settlementProfile } from '../src/editor/world/settlements/SettlementProfile.js';
import { resolvePlaceIdentity } from '../src/worldIdentity/PlaceIdentityResolver.js';
import { resolveSceneRecipe } from '../src/worldIdentity/SceneRecipeResolver.js';
import { LORE_REALM_CATALOG } from '../src/worldIdentity/VisualIdentityCatalog.js';

const source = readFileSync('config/region-peoples.yaml', 'utf8');
const { regions } = yaml.load(source);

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

test('towns are planned from the building shares in the file', () => {
  const generated = readFileSync('src/worldIdentity/RegionBuildings.generated.js', 'utf8').replaceAll('\r\n', '\n');
  assert.equal(generated, moduleText(source), 'run npm run generate:region-peoples');
  for (const [loreRealm, { setting, gate, buildings }] of Object.entries(regions)) {
    if (setting === 'underground') {
      assert.equal(settlementProfile({ id: 1, name: 'Town', population: 5, loreRealm }).gatePost, gate);
      continue;
    }
    const { zoneMix, districtMix } = resolveSceneRecipe({ id: 1, name: 'Town', population: 5, loreRealm });
    assert.deepEqual(zoneMix.core, Object.entries(buildings.zones.core), loreRealm);
    assert.deepEqual(Object.keys(districtMix), Object.keys((buildings.districts ? buildings : regions.lumeshire.buildings).districts), loreRealm);
  }
});

test('a mistake in the buildings is named', () => {
  const broken = change => () => {
    const copy = structuredClone(regions);
    change(copy.contia);
    return regionBuildings(copy);
  };
  assert.throws(broken(({ buildings }) => { buildings.zones.core.towerhouse = 1; }), /contia.zones.core names unknown building "towerhouse"/);
  assert.throws(broken(({ buildings }) => { buildings.zones.mid.house = 0; }), /contia.zones.mid.house needs a share above zero/);
  assert.throws(broken(({ buildings }) => { delete buildings.zones.edge; }), /contia.buildings.zones needs core, mid, edge/);
  assert.throws(broken(row => { row.setting = 'cellar'; }), /contia.setting must be one of/);
  assert.throws(broken(row => { row.setting = 'underground'; }), /contia.buildings: an underground region shows no buildings/);
  assert.throws(broken(row => { row.setting = 'underground'; delete row.buildings; }), /contia.gate: an underground region needs the landmark/);
});
