/**
 * The NPC Lab as the game uses it. Import this file only on demand: neither the library nor its workers belong to
 * startup. It keeps a builder of its own, which knows priorities, movement and shared materials.
 */
import { createNpcBuilder } from '@drusniel/procedural-npc/three';

export { BLOW, CULTURE_IDS, PROFESSIONS, RACE_IDS, normalizeNpcRecipe, recipeOfResident, resolveNpc } from '@drusniel/procedural-npc';
export { ResidentDetail, TownActivities, createNpcCrowd } from '@drusniel/procedural-npc/three';

/**
 * @param {{ createWorker: () => Worker, cacheBytes?: number }} options `cacheBytes` keeps finished bodies for whoever
 *   asks for the same shape again; their numbers are then shared, and nobody may write to them
 */
export const createBuilder = ({ createWorker, cacheBytes = 0 }) => createNpcBuilder({ createWorker, cacheBytes });
