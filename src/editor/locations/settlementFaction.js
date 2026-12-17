/** What a faction may look for in a town, as the map gives it. */
const FEATURES = Object.freeze(['capital', 'port', 'walls', 'citadel', 'plaza', 'temple']);
const NOT = 'not-';

const holds = (settlement, word) => (word.startsWith(NOT) ? !settlement[word.slice(NOT.length)] : Boolean(settlement[word]));

/**
 * Which faction holds a town: the first that names it or whose claim it meets (`settlementEntrances` in
 * instanced-locations.yaml).
 *
 * @param {object} settlement a burg with its features
 * @param {{ id: string, towns: string[], claims: string[][] }[]} factions
 * @returns {string} the faction's id
 */
export function factionOf(settlement, factions) {
  const named = factions.find(({ towns }) => towns.includes(settlement.name));
  return (named ?? factions.find(({ claims }) => claims.some((claim) => claim.every((word) => holds(settlement, word))))).id;
}

/** Throws for a list of factions that could leave a town without one, or that asks for what no town has. */
export function checkFactions(factions, owner) {
  if (!factions?.length) throw new Error(`Instanced locations: ${owner} needs at least one faction.`);
  if (new Set(factions.map(({ id }) => id)).size !== factions.length) throw new Error(`Instanced locations: ${owner} names a faction twice.`);
  for (const { id, towns, claims } of factions) {
    if (!Array.isArray(towns) || !Array.isArray(claims)) throw new Error(`Instanced locations: ${owner}, faction ${id} needs \`towns\` and \`claims\`.`);
    for (const word of claims.flat()) {
      if (!FEATURES.includes(word.startsWith(NOT) ? word.slice(NOT.length) : word)) throw new Error(`Instanced locations: ${owner}, faction ${id} claims by unknown feature "${word}".`);
    }
  }
  if (!factions.at(-1).claims.some((claim) => claim.length === 0)) throw new Error(`Instanced locations: ${owner}: the last faction must claim every town that is left.`);
}
