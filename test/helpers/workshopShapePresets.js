import assert from 'node:assert/strict';
import test from 'node:test';
import { disposeModelParts } from '../../src/editor/assets/modelParts.js';
import { createWorkshopDocumentFromRecipe, resolveWorkshopRecipe } from '../../src/editor/workshop/kernel/WorkshopRecipeBridge.js';
import { normalizeProceduralRecipe } from '../../src/editor/workshop/ProceduralAssetStore.js';
import { createProceduralWorkshopComponentParts } from '../../src/editor/workshop/ProceduralWorkshopComponentParts.js';
import { SHAPE_PRESETS, createShapePreset } from '../../src/editor/workshop/shapes/ShapePresets.js';

/** Test files the presets are dealt over: building them all takes many minutes in one process. */
export const PRESET_SHARDS = 8;

/** Build every preset of one shard at full detail, and check its geometry and saved intent. */
export function testShapePresets(shard) {
  const presets = SHAPE_PRESETS.filter((_, index) => index % PRESET_SHARDS === shard - 1);
  for (const preset of presets) {
    test(`${preset.id} builds finite batched geometry and persists semantic shape intent`, () => {
      const recipe = normalizeProceduralRecipe({
        archetype: 'manor',
        composition: createShapePreset(preset.id),
        detail: 2,
        seed: 1848,
      });
      const roundtrip = resolveWorkshopRecipe(createWorkshopDocumentFromRecipe(recipe));
      assert.deepEqual(roundtrip, recipe);
      const parts = createProceduralWorkshopComponentParts(recipe);
      try {
        assert.ok(parts.length > 0 && parts.length <= 8, `${parts.length} runtime batches`);
        for (const part of parts) {
          assert.ok(part.geometry.getAttribute('position').array.every(Number.isFinite));
          assert.ok(part.geometry.getAttribute('normal').array.every(Number.isFinite));
          assert.ok(part.geometry.boundingBox && !part.geometry.boundingBox.isEmpty());
        }
        assert.equal(parts.components.length, recipe.composition.primitives.length);
        assert.ok(parts.semantics.collisionSlabs.length > 0);
      } finally {
        disposeModelParts(parts);
      }
    });
  }
}
