import { REGION_RACES } from '../../worldIdentity/RegionBuildings.generated.js';
import { tradesFor } from '../people/simulatedPerson.js';
import { drawn } from '../people/Wardrobe.js';

/** Of those whose trade has an outfit of its own, the share that is seen in it; the others wear what people wear there. */
const IN_TRADE = 0.5;

function tradeOf(record, race, professions, wardrobe) {
  if (!record.person) return record.profession;
  const fitting = tradesFor({ role: record.role, sector: record.sector, race, sex: record.person.sex }, professions, wardrobe);
  return fitting.length ? fitting[record.seed % fitting.length] : null;
}

/**
 * Gives a town's residents a race, their own where the World Simulator knows it and otherwise by the shares of its people
 * in config/region-peoples.yaml, and the clothes of their trade or of their country.
 *
 * @param {object[]} records from `residentManifest`
 * @param {{ identity: object, professions: object[], wardrobe: import('../people/Wardrobe.js').Wardrobe, guardsOnly: boolean }} town
 */
export function castTown(records, { identity: { loreRealm, cultureKey }, professions, wardrobe, guardsOnly }) {
  const towns = REGION_RACES[loreRealm] ?? {}, shares = towns[cultureKey] ?? Object.values(towns)[0] ?? { human: 1 }, champion = wardrobe.champions[loreRealm];
  return records.map((record) => {
    const { seed } = record, race = wardrobe.raceOf(record.person?.ancestry) ?? drawn(shares, seed), trade = tradeOf(record, race, professions, wardrobe);
    if (record.champion && champion) return { ...record, race, trade: !record.person || wardrobe.suits(champion, { race, sex: record.person.sex }) ? champion : 'guard' };
    const dressed = wardrobe.knows(trade) && (guardsOnly || drawn({ trade: IN_TRADE, folk: 1 - IN_TRADE }, seed, 13) === 'trade');
    const outfit = dressed ? trade : guardsOnly && record.person ? 'guard' : wardrobe.plain(loreRealm, seed, { race, sex: record.person?.sex });
    return { ...record, race, trade: outfit };
  });
}
