import { SETTLEMENT_SURFACE_SETS } from '../surfaces/SettlementDressing.js';

/** The render that fills a masonry-finished house's frame where the town has no brick. */
export const FRAME_INFILL_FINISH = 'daub';

/** What beds the stone base of a log house: a render colour has no wall there and filled the joints instead. */
export const LOG_BEDDING_FINISH = 'bedding';

/**
 * The recipe a town's house is dressed by. A settlement house's upper walls always
 * stand between timbers or stone corners, and only brick is laid there: rubble needs a wall's depth and
 * read as a stone wall with sticks on it. So a masonry finish keeps its set where the
 * town's rubble role is brick (`ownColour`), and is daubed anywhere else.
 */
export function dressedHouseRecipe(recipe, surfaces) {
  if (recipe.archetype !== 'house') return recipe;
  const logs = recipe.walls === 'logs';
  if (recipe.finish !== 'masonry') return logs ? Object.freeze({ ...recipe, finish: LOG_BEDDING_FINISH }) : recipe;
  if (SETTLEMENT_SURFACE_SETS[surfaces?.rubble?.name]?.ownColour) return recipe;
  return Object.freeze({ ...recipe, finish: logs ? LOG_BEDDING_FINISH : FRAME_INFILL_FINISH });
}
