/**
 * `@drusniel/procedural-npc` as the game uses it. Import this file only on demand: neither the library nor its
 * workers belong to startup.
 */
export { CULTURE_IDS, PROFESSIONS, RACE_IDS, normalizeNpcRecipe, resolveNpc } from '@drusniel/procedural-npc';
export { ResidentDetail, TownActivities, createNpcCrowd } from '@drusniel/procedural-npc/three';
import { createNpcBuilder } from '@drusniel/procedural-npc/three';

/** Bodies are built on threads of their own. */
export const createBuilder = () => createNpcBuilder({
  createWorker: () => new Worker(new URL('./npcBody.worker.js', import.meta.url), { type: 'module' }),
});
