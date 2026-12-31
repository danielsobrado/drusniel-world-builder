import * as library from '@drusniel/procedural-npc';
import { TownActivities, createNpcCrowd } from '@drusniel/procedural-npc/three';

/** What `npcLibrary.js` exports, with bodies built here, for there are no workers in Node. */
export const openNpcLibrary = async () => ({
  ...library, TownActivities, createNpcCrowd,
  createBuilder: () => ({
    look: async (recipe) => {
      const dna = library.resolveNpc(library.normalizeNpcRecipe(recipe));
      return { dna, middle: library.buildMesh(dna, 'far'), far: library.buildMesh(dna, 'far'), motion: library.bakeMotion(dna) };
    },
    dispose() {},
  }),
});
