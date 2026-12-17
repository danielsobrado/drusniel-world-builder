import { normalizeProceduralRecipe } from '../../../workshop/ProceduralAssetStore.js';
import { createWorkshopMaterials } from '../../../workshop/ProceduralWorkshopMaterials.js';
import { withWorkshopSurfaceOverrides } from '../../../workshop/ProceduralWorkshopSurfaceOverrides.js';

/** The workshop only makes materials for its own archetypes: a grown building borrows a rendered house's, for its daub. */
const HOUSE = Object.freeze({ archetype: 'house', variant: 'cottage', finish: 'limewash', width: 8, depth: 6, height: 5 });

/** Grown slots that are graded, lit and snowed on as a workshop family. */
const FAMILY = Object.freeze({ bark: 'wood' });

/** The workshop family a material slot belongs to. */
export const familyOfSlot = (slot) => FAMILY[slot] ?? slot;

/**
 * Materials of a grown building in a town's `surfaces`: the workshop's own, with living bark beside the cut
 * wood. Wood, bark and daub take the colours the form carries.
 */
export function createGrownMaterials(recipe, surfaces) {
  const workshop = normalizeProceduralRecipe({ ...recipe, ...HOUSE });
  const dressed = surfaces && { ...surfaces, plaster: surfaces.daub ?? surfaces.plaster };
  const barked = dressed && { ...dressed, timber: surfaces.bark ?? surfaces.timber, timberTint: null };
  const [materials, { wood: bark, ...others }] = [dressed, barked].map((sets) => withWorkshopSurfaceOverrides(sets, () => createWorkshopMaterials(workshop)));
  for (const material of Object.values(others)) material.dispose();
  for (const material of [materials.wood, materials.mortar, bark]) material.vertexColors = true;
  return { ...materials, bark };
}
