import { resolvePlaceIdentity } from '../../worldIdentity/PlaceIdentityResolver.js';
import { hash32 } from '../stylized/scatterMath.js';
import { seedOf, simulatedPerson } from '../people/simulatedPerson.js';
import { STAND_IN } from './townCast.js';

/** Directions tried for dry and open ground. */
const TRIES = 16;

/**
 * Relatives of somebody the player has slain who have sworn revenge (`avenger` in the export), as records for `NpcSystem`.
 * They lie in wait for the player outside their town, each day in another place, see them from afar and do not soon give up.
 *
 * @param {object} settlement their town
 * @param {object} place
 * @param {?object} place.named document of the town (WorldSimRoster)
 * @param {{ x: number, z: number }} place.centre of the town
 * @param {number} place.reach metres from there to the edge of the town
 * @param {?import('../people/Wardrobe.js').Wardrobe} place.wardrobe
 * @param {(x: number, z: number) => boolean} place.standsOn
 */
export function ambush(settlement, { named, centre, reach, wardrobe, standsOn }) {
  const rules = wardrobe?.bandits?.avenger, sworn = rules ? named?.outlaws?.filter(({ avenger }) => avenger) ?? [] : [];
  if (!sworn.length) return [];
  const { loreRealm, cultureKey } = resolvePlaceIdentity(settlement), { outfit, waits, wander, ...hostile } = rules;
  return sworn.flatMap((outlaw) => {
    const seed = seedOf(outlaw.id), from = hash32(seed ^ Math.imul(named.day, 7919)) / 0xffffffff, race = wardrobe.raceOf(outlaw.identity?.ancestryId) ?? 'human';
    const spot = Array.from({ length: TRIES }, (_, index) => (from + index / TRIES) * Math.PI * 2)
      .map((turn) => ({ x: centre.x + Math.cos(turn) * (reach + waits), z: centre.z + Math.sin(turn) * (reach + waits) })).find(({ x, z }) => standsOn(x, z));
    return spot ? [{
      id: outlaw.id, settlementId: settlement.id, kind: `${STAND_IN}${race}:${outfit}`, race, trade: outfit, person: simulatedPerson(outlaw, named),
      profession: outfit, professionTitle: 'Avenger', role: 'outlaw', loreRealm, cultureKey, ...spot, wander, seed, hostile,
    }] : [];
  });
}
