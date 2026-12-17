import { hash32 } from '../stylized/scatterMath.js';
import { resolvePlaceIdentity } from '../../worldIdentity/PlaceIdentityResolver.js';
import { REGION_RACES } from '../../worldIdentity/RegionBuildings.generated.js';
import { drawn } from '../people/Wardrobe.js';
import { STAND_IN } from './townCast.js';

/**
 * Who keeps a camp of outlaws: people of the country it lies in, the first of them its chief, as records for `NpcSystem`.
 * They are nobody's population. They let no stranger near (`hostile`).
 *
 * @param {object} settlement a camp (SettlementLairs)
 * @param {{ tileSize: number, worldSeed: number, spots: ?{ x: number, z: number }[], wardrobe: ?import('../people/Wardrobe.js').Wardrobe }} camp
 *   `spots` round the fire and before the tents (gatheringSpots); `wardrobe` from config/mock-people.yaml: without clothes there is nobody
 */
export function banditBand(settlement, { tileSize, worldSeed, spots, wardrobe }) {
  if (!wardrobe?.bandits) return [];
  const { band: [least, most], outfits, chief, notice, leash, reach, wander, life, blow } = wardrobe.bandits, { loreRealm, cultureKey } = resolvePlaceIdentity(settlement);
  const shares = REGION_RACES[loreRealm]?.[cultureKey] ?? Object.values(REGION_RACES[loreRealm] ?? {})[0] ?? { human: 1 };
  const seedOf = (index) => hash32(worldSeed ^ Math.imul(settlement.id, 977) ^ index), middle = { x: settlement.cellX * tileSize, z: -settlement.cellZ * tileSize };
  return Array.from({ length: least + seedOf(99) % (most - least + 1) }, (_, index) => {
    const seed = seedOf(index), turn = seed / 0xffffffff * Math.PI * 2, spot = spots?.length ? spots[index % spots.length] : middle, aside = index < (spots?.length ?? 0) ? 0.3 : 1.6;
    const race = drawn(shares, seed), leads = index === 0, trade = leads ? chief.outfit : outfits[seed % outfits.length];
    return {
      id: `settlement:${settlement.id}:bandit:${index}`, settlementId: settlement.id, kind: `${STAND_IN}${race}:${trade}`, race, trade,
      profession: trade, professionTitle: leads ? 'Bandit Chief' : 'Bandit', role: 'outlaw', loreRealm, cultureKey,
      x: spot.x + Math.cos(turn) * aside, z: spot.z + Math.sin(turn) * aside, wander, seed, hostile: { notice, leash, reach, life: leads ? chief.life : life, blow: leads ? chief.blow : blow },
    };
  });
}
