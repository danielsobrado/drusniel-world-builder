import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3 } from 'three/webgpu';
import { buildingRecipe, generatedHouseArchitecture, architecturePoolSuffix } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { SETTLEMENT_STYLES } from '../src/editor/world/settlements/SettlementProfile.js';
import { normalizeProceduralRecipe } from '../src/editor/workshop/ProceduralAssetStore.js';
import { createProceduralWorkshopComponentParts } from '../src/editor/workshop/ProceduralWorkshopComponentParts.js';
import { disposeModelParts } from '../src/editor/assets/modelParts.js';
import { tradeEntranceProfile } from '../src/editor/workshop/village/HouseTradeEntrance.js';
import { tradeChimneyPots } from '../src/editor/workshop/village/HouseDetails.js';

const style = SETTLEMENT_STYLES[0];
const grammar = { entranceTreatment: 'awning-front', chimneyStyle: 'stone-stack', roofForm: 'gable', wallLayering: 'stone' };

test('authored trade keys include only the consumed entrance and chimney choices', () => {
  const architecture = generatedHouseArchitecture('shop', 0, grammar);
  assert.deepEqual(architecture, { entranceTreatment: 'awning-front', chimneyStyle: 'stone-stack' });
  assert.deepEqual(generatedHouseArchitecture('shop', 0, { ...grammar, roofForm: 'hip', wallLayering: 'timber' }), architecture);
  assert.notEqual(architecturePoolSuffix(architecture), architecturePoolSuffix({ ...architecture, entranceTreatment: 'flush-door' }));
  assert.notEqual(architecturePoolSuffix(architecture), architecturePoolSuffix({ ...architecture, chimneyStyle: 'double-hearth' }));
  assert.deepEqual(normalizeProceduralRecipe(buildingRecipe(style, 'shop', 0, { architecture })).houseArchitecture, architecture);
  assert.throws(() => normalizeProceduralRecipe(buildingRecipe(style, 'shop', 0, { architecture: { entranceTreatment: 'unknown' } })));
  assert.throws(() => normalizeProceduralRecipe(buildingRecipe(style, 'shop', 0, { architecture: { ...architecture, roofForm: 'gable' } })));
  assert.equal(generatedHouseArchitecture('wall', 0, grammar), null);
  assert.deepEqual(generatedHouseArchitecture('warehouse', 0, grammar), { entranceTreatment: 'awning-front' });
});

test('trade canopy fits available headroom and never introduces doorway posts', () => {
  const awning = tradeEntranceProfile('awning-front', 1.1, 2.2, 3.25, 4);
  const porch = tradeEntranceProfile('covered-porch', 1.1, 2.2, 3.25, 4);
  assert.ok(awning.high > awning.low && awning.low > 2.2);
  assert.ok(porch.reach > awning.reach);
  assert.equal(tradeEntranceProfile('awning-front', 1.1, 2.2, 2.25, 4), null);
  assert.equal(tradeEntranceProfile('awning-front', 1.1, 2.2, 3.25, 1), null);
  assert.equal(tradeEntranceProfile('awning-front', NaN, 2.2, 3.25, 4), null);
  assert.equal(tradeEntranceProfile('stone-steps', 1.1, 2.2, 3.25, 4), null);
});

test('chimney crown policy preserves legacy recipes and differentiates trade flues', () => {
  assert.equal(tradeChimneyPots(null, 2), 2);
  assert.equal(tradeChimneyPots({ chimneyStyle: 'none' }, 2), 2);
  const pots = (chimneyStyle, authored = 2) => tradeChimneyPots({ entranceTreatment: 'awning-front', chimneyStyle }, authored);
  assert.equal(pots('forge-flue', 0), 0);
  assert.equal(pots('forge-flue'), 1);
  assert.equal(pots('double-hearth'), 2);
  assert.equal(pots('stone-stack'), 1);
  assert.equal(pots('none'), 0);
});

function bounds(parts) {
  const box = new Box3().makeEmpty();
  for (const part of parts) {
    part.geometry.computeBoundingBox();
    box.union(part.geometry.boundingBox.clone().applyMatrix4(part.matrix));
  }
  return box;
}

test('authored shop façade geometry changes while entrance pivots and horizontal envelope stay fixed', () => {
  const recipe = buildingRecipe(style, 'shop', 0, { openDoor: false });
  const base = createProceduralWorkshopComponentParts(recipe);
  let awning;
  try {
    awning = createProceduralWorkshopComponentParts({ ...recipe, houseArchitecture: { entranceTreatment: 'awning-front' } });
    const original = bounds(base), changed = bounds(awning);
    for (const axis of ['x', 'z']) {
      assert.ok(Math.abs(original.min[axis] - changed.min[axis]) < 1e-5);
      assert.ok(Math.abs(original.max[axis] - changed.max[axis]) < 1e-5);
    }
    const doors = parts => parts.components.filter(part => part.kind === 'door').map(part => ({ id: part.id, pivot: part.pivot, size: part.attachmentSize }));
    assert.deepEqual(doors(awning), doors(base));
    const vertices = parts => parts.reduce((total, part) => total + part.geometry.attributes.position.count, 0);
    assert.ok(vertices(awning) > vertices(base), 'shop awning should add visible geometry');
  } finally {
    disposeModelParts(base);
    if (awning) disposeModelParts(awning);
  }
});
