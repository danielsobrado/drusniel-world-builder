/**
 * How a house dresses its plastered storeys: what stands at their corners, and what trims their openings, floor lines
 * and gables. A recipe names one in `dressing`; without it a house is timber-framed.
 */
export const HOUSE_DRESSINGS = Object.freeze({
  /** Half-timbered from corner to corner. */
  timber: Object.freeze({ corners: 'timber', trim: 'timber' }),
  /** Render between stone corners, with timber windows, shutters and gables. */
  quoined: Object.freeze({ corners: 'stone', trim: 'timber' }),
  /** Render between stone corners, with stone round every opening and a stone course at every floor. */
  stone: Object.freeze({ corners: 'stone', trim: 'stone' }),
});

/** The house designs that can be raised with stone corners. The others hang over their ground floor by design. */
export const STONE_CORNERED_VARIANTS = Object.freeze(new Set(['generated', 'cottage', 'rowhouse', 'townhouse', 'shop']));

export const houseDressing = (recipe) => HOUSE_DRESSINGS[recipe.dressing] ?? HOUSE_DRESSINGS.timber;

/** Stone corners must stand on the corners below, so such a house rises straight: nothing of it is jettied. */
export const risesStraight = (recipe) => houseDressing(recipe).corners === 'stone';
