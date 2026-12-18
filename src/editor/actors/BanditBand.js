import { hash32 } from '../stylized/scatterMath.js';
import { resolvePlaceIdentity } from '../../worldIdentity/PlaceIdentityResolver.js';
import { REGION_RACES } from '../../worldIdentity/RegionBuildings.generated.js';
import { seedOf as seedOfPerson, simulatedPerson } from '../people/simulatedPerson.js';
import { drawn } from '../people/Wardrobe.js';
import { STAND_IN } from './townCast.js';

/**
 * Who keeps a camp of outlaws, as records for `NpcSystem`, the first of them its chief: the World Simulator's outlaws of
 * the town in whose country it lies, or nameless people of that country where it knows of none. They let no stranger near
 * (`hostile`).
 *
 * @param {object} settlement a camp (SettlementLairs)
 * @param {object} camp
 * @param {number} camp.tileSize
 * @param {number} camp.worldSeed
 * @param {?{ x: number, z: number }[]} camp.spots round the fire and before the tents (gatheringSpots)
 * @param {?import('../people/Wardrobe.js').Wardrobe} camp.wardrobe from config/mock-people.yaml: without clothes there is nobody
 * @param {?object} [camp.named] document of the town (WorldSimRoster); without `outlaws` it says nothing of the camp
 */
export function banditBand(settlement, { tileSize, worldSeed, spots, wardrobe, named = null }) {
  if (!wardrobe?.bandits) return [];
  const { band: [least, most], outfits, chief, notice, leash, reach, wander, life, blow } = wardrobe.bandits, { loreRealm, cultureKey } = resolvePlaceIdentity(settlement);
  const shares = REGION_RACES[loreRealm]?.[cultureKey] ?? Object.values(REGION_RACES[loreRealm] ?? {})[0] ?? { human: 1 };
  const seedOf = (index) => hash32(worldSeed ^ Math.imul(settlement.id, 977) ^ index), middle = { x: settlement.cellX * tileSize, z: -settlement.cellZ * tileSize };
  const nameless = () => Array.from({ length: least + seedOf(99) % (most - least + 1) }, (_, index) => ({ id: `settlement:${settlement.id}:bandit:${index}`, seed: seedOf(index) }));
  // Who has an oath to keep lies in wait elsewhere (ambush).
  const band = named?.outlaws?.filter(({ avenger }) => !avenger).map((outlaw) => ({ id: outlaw.id, seed: seedOfPerson(outlaw.id), person: simulatedPerson(outlaw, named) })) ?? nameless();
  return band.map(({ id, seed, person = null }, index) => {
    const turn = seed / 0xffffffff * Math.PI * 2, spot = spots?.length ? spots[index % spots.length] : middle, aside = index < (spots?.length ?? 0) ? 0.3 : 1.6;
    const race = wardrobe.raceOf(person?.ancestry) ?? drawn(shares, seed), leads = index === 0, trade = leads ? chief.outfit : outfits[seed % outfits.length];
    return {
      id, settlementId: settlement.id, kind: `${STAND_IN}${race}:${trade}`, race, trade, person,
      profession: trade, professionTitle: leads ? 'Bandit Chief' : 'Bandit', role: 'outlaw', loreRealm, cultureKey,
      x: spot.x + Math.cos(turn) * aside, z: spot.z + Math.sin(turn) * aside, wander, seed, hostile: { notice, leash, reach, life: leads ? chief.life : life, blow: leads ? chief.blow : blow },
    };
  });
}
