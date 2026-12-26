import assert from 'node:assert/strict';
import test from 'node:test';

import { SETTLEMENT_BUILDINGS, buildingRecipe, dressingFor } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { SETTLEMENT_STYLES } from '../src/editor/world/settlements/SettlementProfile.js';
import { normalizeProceduralRecipe } from '../src/editor/workshop/ProceduralAssetStore.js';
import { createRandom } from '../src/editor/workshop/ProceduralRandom.js';
import { courseStones } from '../src/editor/workshop/ProceduralWorkshopDressings.js';
import { HOUSE_DRESSINGS, STONE_CORNERED_VARIANTS, risesStraight } from '../src/editor/workshop/village/HouseDressing.js';
import { resolveGeneratedHouseGrammar } from '../src/editor/workshop/village/GeneratedHouseGrammar.js';
import { rowhouseDesign } from '../src/editor/workshop/village/variants/RowHouse.js';
import { shopDesign } from '../src/editor/workshop/village/variants/Shop.js';
import { townhouseDesign } from '../src/editor/workshop/village/variants/TownHouse.js';

const DWELLINGS = ['house', 'townhouse', 'shop'];
const dealt = (style) => DWELLINGS.flatMap((kind) => SETTLEMENT_BUILDINGS[kind].map((_, variant) => dressingFor(style, kind, variant)));

test('every town mixes its dressings, and all three are met with across the regions', () => {
  const met = new Set();
  for (const style of SETTLEMENT_STYLES) {
    const dressings = dealt(style);
    if (style.walls === 'logs') { assert.ok(dressings.every((dressing) => dressing === null), style.key); continue; }
    assert.ok(dressings.every((dressing) => dressing in HOUSE_DRESSINGS), style.key);
    assert.ok(new Set(dressings).size > 1, `${style.key} mixes`);
    dressings.forEach((dressing) => met.add(dressing));
  }
  assert.deepEqual([...met].sort(), Object.keys(HOUSE_DRESSINGS).sort());
});

test('a design that hangs over its ground floor is never given stone corners', () => {
  for (const style of SETTLEMENT_STYLES) for (const [kind, entries] of Object.entries(SETTLEMENT_BUILDINGS)) entries.forEach((entry, variant) => {
    if (entry.archetype === 'house' && !STONE_CORNERED_VARIANTS.has(entry.variant)) assert.equal(risesStraight(buildingRecipe(style, kind, variant)), false, `${kind} ${variant}`);
  });
});

test('stone corners stand on the corners below them', () => {
  const recipe = (variant, dressing, seed = 7) => normalizeProceduralRecipe({ archetype: 'house', variant, width: 9, depth: 8, height: 8.5, seed, dressing });
  for (const dressing of ['quoined', 'stone']) {
    for (const [variant, design] of [['rowhouse', rowhouseDesign], ['shop', shopDesign], ['townhouse', townhouseDesign]]) {
      const storeys = design(recipe(variant, dressing)).storeys.filter((storey) => storey.dressing !== 'timber');
      for (const { box } of storeys) for (const edge of ['x0', 'x1', 'z0', 'z1']) assert.equal(box[edge], storeys[0].box[edge], `${variant} ${edge}`);
    }
    for (let seed = 1; seed < 40; seed += 1) {
      const grammar = resolveGeneratedHouseGrammar(recipe('generated', dressing, seed));
      assert.ok(grammar.jetties.every((jetty) => jetty === 0));
      assert.notEqual(grammar.groundWall, 'boards');
    }
  }
  assert.ok(shopDesign(recipe('shop', 'timber')).storeys[1].box.z1 > shopDesign(recipe('shop', 'timber')).storeys[0].box.z1, 'timber still oversails');
});

test('a dressing is kept only where it is named, and an unknown one is refused', () => {
  assert.equal('dressing' in normalizeProceduralRecipe({ archetype: 'house', variant: 'shop' }), false);
  assert.equal(normalizeProceduralRecipe({ archetype: 'house', variant: 'shop', dressing: 'stone' }).dressing, 'stone');
  assert.throws(() => normalizeProceduralRecipe({ archetype: 'house', variant: 'shop', dressing: 'marble' }), /dressing/);
});

test('a stone course fills its stretch with stones of unlike length and only a joint between them', () => {
  const stones = courseStones({ from: 0, to: 8, y0: 2, y1: 2.24 }, createRandom(5));
  const ends = stones.map(({ x, corners }) => [x + Math.min(...corners.map(([cx]) => cx)), x + Math.max(...corners.map(([cx]) => cx))]);
  assert.ok(ends[0][0] < 0.07 && ends.at(-1)[1] > 7.93);
  ends.slice(1).forEach(([start], index) => assert.ok(start - ends[index][1] > 0 && start - ends[index][1] < 0.12));
  const lengths = ends.map(([a, b]) => b - a);
  assert.ok(Math.max(...lengths) > Math.min(...lengths) * 1.25);
});
