export const DIFFICULTY_EVENT = 'world:difficulty';

function defaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

const known = ({ levels, standard }, id) => (typeof id === 'string' && Object.hasOwn(levels, id) ? id : standard);

/** The level a player has chosen, by its id. @param {object} config `difficulty` from config/combat.yaml */
export function readDifficulty(config, storage = defaultStorage()) {
  try {
    return known(config, storage?.getItem(config.storageKey));
  } catch {
    return config.standard;
  }
}

/** Keeps a level and tells the game, which follows at once. @returns {string} the level that holds now */
export function writeDifficulty(config, id, { storage = defaultStorage(), target = globalThis } = {}) {
  const level = known(config, id);
  try {
    storage?.setItem(config.storageKey, level);
  } catch {
    // Private windows keep it for the session.
  }
  target.dispatchEvent?.(new CustomEvent(DIFFICULTY_EVENT, { detail: level }));
  return level;
}
