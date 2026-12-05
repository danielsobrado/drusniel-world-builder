import assert from 'node:assert/strict';
import test from 'node:test';
import { buildingEntry, buildingRecipe, SETTLEMENT_BUILDINGS } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { planSettlement } from '../src/editor/world/settlements/SettlementPlanner.js';
import { SETTLEMENT_STYLES, settlementProfile } from '../src/editor/world/settlements/SettlementProfile.js';
import { storeyTarget, storeyWeight } from '../src/editor/world/settlements/SettlementStoreys.js';
import { resolveGeneratedHouseGrammar } from '../src/editor/workshop/village/GeneratedHouseGrammar.js';
import { normalizeProceduralRecipe } from '../src/editor/workshop/ProceduralAssetStore.js';

const DWELLINGS = ['house', 'townhouse'];
const town = (id) => ({ id, name: `Town ${id}`, cellX: 0, cellZ: 0, population: 6, culture: id % 4 });

test('a plot aims taller near the centre and on a roomier plot', () => {
  assert.ok(storeyTarget(0.1, 85) > 2.4 && storeyTarget(1, 85) === 1);
  assert.ok(storeyTarget(0.5, 140) > storeyTarget(0.5, 50));
  assert.ok(storeyWeight(3, 0.1, 85) > storeyWeight(1, 0.1, 85));
  assert.ok(storeyWeight(1, 0.95, 85) > storeyWeight(3, 0.95, 85));
  // Soft, not a rule: every height keeps some chance everywhere in the town.
  for (const ratio of [0, 0.5, 1]) for (const storeys of [1, 2, 3]) assert.ok(storeyWeight(storeys, ratio, 85) > 0.01);
  assert.equal(storeyWeight(undefined, 0.2, 85), 1);
});

test('every dwelling declares its storeys, and a generated one builds exactly that many', () => {
  for (const kind of DWELLINGS) {
    SETTLEMENT_BUILDINGS[kind].forEach((entry, index) => {
      assert.ok([1, 2, 3].includes(entry.storeys), `${kind} ${index}`);
      if (entry.outerFeatures) assert.ok(entry.storeys > 1, `${kind} ${index}: a balcony or stair needs an upper floor`);
      if (entry.variant !== 'generated') return;
      for (const style of SETTLEMENT_STYLES) {
        const recipe = normalizeProceduralRecipe(buildingRecipe(style, kind, index));
        assert.equal(resolveGeneratedHouseGrammar(recipe).storeys, entry.storeys, `${style.key} ${kind} ${index}`);
        assert.deepEqual(recipe.outerFeatures ?? [], [...(entry.outerFeatures ?? [])].sort());
      }
    });
  }
  const features = DWELLINGS.flatMap((kind) => SETTLEMENT_BUILDINGS[kind].flatMap((entry) => entry.outerFeatures ?? []));
  assert.ok(features.includes('balcony') && features.includes('stair'));
});

test('an unknown outer feature is refused at the recipe boundary', () => {
  assert.throws(() => normalizeProceduralRecipe({ archetype: 'house', variant: 'generated', outerFeatures: ['moat'] }), /outer feature/);
});

test('the same plot always gets the same building', () => {
  const pick = (plan) => plan.buildings.map(({ kind, variant, x, z }) => `${kind}:${variant}:${x.toFixed(3)}:${z.toFixed(3)}`);
  for (const id of [3, 8]) {
    assert.deepEqual(pick(planSettlement({ settlement: town(id), worldSeed: 7, routeBearings: [0.4, 2.2, 4.1] })),
      pick(planSettlement({ settlement: town(id), worldSeed: 7, routeBearings: [0.4, 2.2, 4.1] })));
  }
});

test('a town street mixes one, two and three storeys, rising toward the centre', () => {
  const counts = { 1: 0, 2: 0, 3: 0 };
  const byZone = { inner: [], outer: [] };
  let featured = 0;
  let dwellings = 0;
  for (let id = 1; id <= 8; id += 1) {
    const settlement = town(id);
    const { radius } = settlementProfile(settlement);
    const plan = planSettlement({ settlement, worldSeed: 11, routeBearings: [0.3, 1.9, 4] });
    for (const building of plan.buildings) {
      if (!DWELLINGS.includes(building.kind)) continue;
      const entry = buildingEntry(building.kind, building.variant);
      dwellings += 1;
      counts[entry.storeys] += 1;
      if (entry.outerFeatures) featured += 1;
      const ratio = Math.hypot(building.x, building.z) / radius;
      if (ratio < 0.4) byZone.inner.push(entry.storeys);
      else if (ratio > 0.75) byZone.outer.push(entry.storeys);
    }
  }
  const share = (storeys) => counts[storeys] / dwellings;
  assert.ok(dwellings > 300, `${dwellings} dwellings`);
  for (const storeys of [1, 2, 3]) assert.ok(share(storeys) >= 0.1 && share(storeys) <= 0.65, `${storeys} storeys: ${share(storeys).toFixed(2)}`);
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  assert.ok(mean(byZone.inner) > mean(byZone.outer) + 0.4, `inner ${mean(byZone.inner).toFixed(2)}, outer ${mean(byZone.outer).toFixed(2)}`);
  assert.ok(featured / dwellings >= 0.12, `${featured} of ${dwellings} with a balcony or stair`);
});
