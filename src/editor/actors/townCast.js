import { REGION_RACES } from '../../worldIdentity/RegionBuildings.generated.js';
import { drawn } from '../people/Wardrobe.js';

/** Residents drawn as stand-in people have a kind that begins so; all others name one of our own models. */
export const STAND_IN = 'stand-in:';
/** Of those whose trade has an outfit of its own, the share that is seen in it; the others wear what people wear there. */
const IN_TRADE = 0.5;
/** Where the World Simulator's people work, as the `role` of a realm's professions (config/visual-identity.yaml). */
const ROLES = Object.freeze({
  security: ['defense', 'military'], trade: ['trade', 'logistics'], crafts: ['craft', 'industry'], services: ['craft', 'trade'], agriculture: ['agriculture', 'pastoral', 'gathering'], extraction: ['mining', 'gathering'],
});

function tradeOf(record, professions, wardrobe) {
  if (!record.person) return record.profession;
  const roles = ROLES[record.role === 'trader' ? 'trade' : record.sector] ?? [], fitting = professions.filter(({ id, role }) => roles.includes(role) && wardrobe.knows(id));
  return fitting.length ? fitting[record.seed % fitting.length].id : null;
}

/**
 * Gives a town's residents a race, by the shares of its people in config/region-peoples.yaml, and the clothes of their
 * trade or of their country. A capital's paladin and a share of the human villagers keep our own models.
 *
 * @param {object[]} records from `residentManifest`
 * @param {{ identity: object, professions: object[], wardrobe: ?import('../people/Wardrobe.js').Wardrobe, guardsOnly: boolean }} town
 */
export function castTown(records, { identity: { loreRealm, cultureKey }, professions, wardrobe, guardsOnly }) {
  const towns = REGION_RACES[loreRealm];
  if (!wardrobe || !towns) return records;
  const shares = towns[cultureKey] ?? Object.values(towns)[0], folk = wardrobe.folk[loreRealm] ?? wardrobe.folk.anywhere;
  return records.map((record) => {
    if (record.kind === 'paladin' && !guardsOnly) return record;
    const { seed } = record, race = drawn(shares, seed), trade = tradeOf(record, professions, wardrobe);
    if (race === 'human' && !guardsOnly && drawn({ own: wardrobe.models.villager, standIn: 1 - wardrobe.models.villager }, seed, 12) === 'own') return record;
    const dressed = wardrobe.knows(trade) && (guardsOnly || drawn({ trade: IN_TRADE, folk: 1 - IN_TRADE }, seed, 13) === 'trade');
    const outfit = dressed ? trade : folk[seed % folk.length];
    return { ...record, kind: `${STAND_IN}${race}:${outfit}`, race, trade: outfit };
  });
}
