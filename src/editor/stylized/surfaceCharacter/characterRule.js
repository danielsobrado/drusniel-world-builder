import { hash32 } from '../scatterMath.js';
import { surfaceCharacter } from './SurfaceCharacterConfig.js';

/**
 * How much of each thing one tree or building has gathered, as multipliers on
 * the amount its material lays by default. Deterministic from the placement's
 * own seed, so every part and every LOD of it agrees and it survives streaming.
 */
export const NEUTRAL_CHARACTER = Object.freeze([1, 1, 1]);
/** The order of the three values, here, in the biome rows and in the shaders. */
export const TRUNK_CHARACTER_FIELDS = Object.freeze(['moss', 'lichen', 'dirt']);
export const BUILDING_CHARACTER_FIELDS = Object.freeze(['moss', 'grime', 'wear']);
/** Most of a thing any one placement carries. */
export const CHARACTER_MAX = 3;

/** An old tree has had time to grow a coat; a sapling has not. */
const AGE_FACTORS = Object.freeze({
  sapling: Object.freeze([0.35, 0.3, 0.9]),
  young: Object.freeze([0.75, 0.7, 1]),
  mature: Object.freeze([1.05, 1.05, 1]),
  ancient: Object.freeze([1.4, 1.35, 1.1]),
  dead: Object.freeze([0.9, 1.6, 1]),
});
/** The poor patch late, the rich scrub and repaint. */
const WEALTH_FACTORS = Object.freeze({
  poor: Object.freeze([1.25, 1.35, 1.35]),
  common: NEUTRAL_CHARACTER,
  prosperous: Object.freeze([0.8, 0.75, 0.8]),
  noble: Object.freeze([0.65, 0.6, 0.65]),
});
/**
 * Goods in daily use, moved and wiped. They also stand wholly inside the damp band moss climbs
 * from a wall's foot, so at a wall's amount they turned green from top to bottom.
 */
const HANDLED_FACTOR = Object.freeze([0.25, 0.7, 1]);
const HANDLED_KINDS = new Set(['stall', 'barrels', 'cart', 'farmCart', 'bench']);
/** Walls, towers and gates stand open to the weather and nobody scrubs or repaints them. */
const DEFENCE_FACTOR = Object.freeze([2.6, 1.4, 1.2]);
const DEFENCE_KINDS = new Set(['wall', 'gatehouse', 'tower', 'keep']);
/** What a kind of thing gathers against a house, or null. */
const kindFactor = (kind) => (HANDLED_KINDS.has(kind) ? HANDLED_FACTOR : DEFENCE_KINDS.has(kind) ? DEFENCE_FACTOR : null);

/**
 * One draw in [-1, 1] about zero. Mostly mild, with about one in six (the outer
 * twelfth at each end) clearly heavy or clearly bare.
 */
export function characterDraw(seed, channel) {
  const roll = hash32(Math.imul(Math.floor(seed * 0x7fffffff), 0x9e3779b1) ^ Math.imul(channel + 1, 0x632be59b)) / 0xffffffff;
  const t = roll * 2 - 1;
  return 0.35 * t + 0.65 * t ** 5;
}

function gather(seed, spread, ...factors) {
  return NEUTRAL_CHARACTER.map((_, channel) => {
    const amount = factors.reduce((product, factor) => product * (factor?.[channel] ?? 1), 1 + spread * characterDraw(seed, channel));
    return Math.min(CHARACTER_MAX, Math.max(0, amount));
  });
}

/** `[moss, lichen, dirt]` of one tree; `biome` is its tile's `trunk` row. */
export function treeCharacter({ seed, ageClass = 'mature', biome = null }, settings = surfaceCharacter()) {
  if (!settings.enabled) return NEUTRAL_CHARACTER;
  return gather(seed, settings.spread, biome, AGE_FACTORS[ageClass]);
}

/** `[moss, grime, wear]` of one building or piece of street furniture; `biome` is its town's `building` row. */
export function buildingCharacter({ seed, kind = null, wealthTier = 'common', biome = null }, settings = surfaceCharacter()) {
  if (!settings.enabled || !settings.buildings.enabled) return NEUTRAL_CHARACTER;
  return gather(seed, settings.buildings.spread, biome, WEALTH_FACTORS[wealthTier], kindFactor(kind));
}
