/** A blow as a round from 0 to 1, landing at 1: where one waits to begin, and from where it can no longer be held back. */
const READY = 0.4, DRAWN = 0.88, LIFTS = 0.6, RECOVERS = 0.25;

/**
 * Goes on with the blows of somebody who stands over the player.
 * @param {{ swing?: number }} fighter keeps its place in the round
 * @param {boolean} menacing
 * @param {number} every seconds to a round
 * @param {import('./Combat.js').Combat} combat
 * @returns {boolean} whether a blow landed
 */
export function swing(fighter, menacing, every, combat, seconds) {
  if (!menacing) { fighter.swing = READY; return false; }
  const from = fighter.swing ?? READY, to = from + seconds * combat.level.pace / every;
  if (from <= DRAWN && to > DRAWN && !combat.mayStrike()) { fighter.swing = DRAWN; return false; }
  fighter.swing = to % 1;
  return to >= 1;
}

/** How far into a blow the body is: drawn back at -1, at its furthest at 1. */
export function lungeAt(round = READY) {
  if (round < RECOVERS) return 1 - round / RECOVERS;
  if (round < LIFTS) return 0;
  return round < DRAWN ? -(round - LIFTS) / (DRAWN - LIFTS) : -1 + 2 * (round - DRAWN) / (1 - DRAWN);
}

/** How far over a body has gone, in radians, so many seconds after it was slain. */
export const toppled = (seconds) => Math.min(1, seconds / 0.45) ** 2 * Math.PI / 2;
