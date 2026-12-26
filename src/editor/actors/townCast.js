import { REGION_RACES } from '../../worldIdentity/RegionBuildings.generated.js';
import { tradesFor } from '../people/simulatedPerson.js';
import { drawn } from '../people/Wardrobe.js';

/** Residents drawn as stand-in people have a kind that begins so; all others name one of our own models. */
export const STAND_IN = 'stand-in:';
/** Of those whose trade has an outfit of its own, the share that is seen in it; the others wear what people wear there. */
const IN_TRADE = 0.5;

function tradeOf(record, race, professions, wardrobe) {
  if (!record.person) return record.profession;
  const fitting = tradesFor({ role: record.role, sector: record.sector, race, sex: record.person.sex }, professions, wardrobe);
  return fitting.length ? fitting[record.seed % fitting.length] : null;
}

/**
 * Gives a town's residents a race, their own where the World Simulator knows it and otherwise by the shares of its people
 * in config/region-peoples.yaml, and the clothes of their trade or of their country. A capital's paladin and a share of
 * the human villagers keep our own models, the villagers only where not `standInsOnly`.
 *
 * @param {object[]} records from `residentManifest`
 * @param {{ identity: object, professions: object[], wardrobe: ?import('../people/Wardrobe.js').Wardrobe, guardsOnly: boolean, standInsOnly?: boolean }} town
 */
export function castTown(records, { identity: { loreRealm, cultureKey }, professions, wardrobe, guardsOnly, standInsOnly = false }) {
  const towns = REGION_RACES[loreRealm];
  if (!wardrobe || !towns) return records;
  const shares = towns[cultureKey] ?? Object.values(towns)[0];
  return records.map((record) => {
    if (record.kind === 'paladin' && !guardsOnly) return record;
    const { seed } = record, race = wardrobe.raceOf(record.person?.ancestry) ?? drawn(shares, seed), trade = tradeOf(record, race, professions, wardrobe);
    if (race === 'human' && !guardsOnly && !standInsOnly && drawn({ own: wardrobe.models.villager, standIn: 1 - wardrobe.models.villager }, seed, 12) === 'own') return record;
    const dressed = wardrobe.knows(trade) && (guardsOnly || drawn({ trade: IN_TRADE, folk: 1 - IN_TRADE }, seed, 13) === 'trade');
    const outfit = dressed ? trade : guardsOnly && record.person ? 'guard' : wardrobe.plain(loreRealm, seed, { race, sex: record.person?.sex });
    return { ...record, kind: `${STAND_IN}${race}:${outfit}`, race, trade: outfit };
  });
}
