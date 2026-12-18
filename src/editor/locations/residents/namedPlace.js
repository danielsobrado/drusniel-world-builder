import { resolveSceneRecipe } from '../../../worldIdentity/SceneRecipeResolver.js';
import { isSeen, seedOf, simulatedPerson, titleOf, tradesFor } from '../../people/simulatedPerson.js';
import { drawn } from '../../people/Wardrobe.js';

/** Of those who walk about, the share seen in the clothes of their trade. */
const IN_TRADE = 0.6;

/** The kind of post somebody's own work belongs to (`post` in peoplePlace and peopleHold), or null. */
function postOf({ role, profession, workplace }) {
  if (workplace?.sector === 'security') return 'watch';
  if (profession === 'smith') return 'forge';
  if (role === 'trader' || workplace?.sector === 'trade') return 'stall';
  return workplace?.sector === 'agriculture' ? 'bed' : null;
}

/** The clothes of the post they stand at, those of their own trade, or what people wear there. */
function dress({ slot, who, seed, realm, professions, wardrobe }) {
  if (slot.post !== null && wardrobe.suits(slot.trade, who)) return slot.trade;
  if (slot.post === 'watch') return 'guard';
  const fitting = tradesFor(who, professions, wardrobe), inTrade = slot.post !== null || drawn({ trade: IN_TRADE, folk: 1 - IN_TRADE }, seed, 13) === 'trade';
  return fitting.length && inTrade ? fitting[seed % fitting.length] : wardrobe.plain(realm, seed, who);
}

/**
 * Puts the World Simulator's people of a town in the place of the nameless ones who are about in its city. Each takes over
 * somebody's post or rounds, so the ways and the count stay as they are. Whoever had a place keeps it.
 *
 * @param {object} options
 * @param {object[]} options.slots the nameless, from `peoplePlace` or `peopleHold`
 * @param {object} options.document of the town (WorldSimRoster)
 * @param {{ realm: string, people: string }} options.rules
 * @param {import('../../people/Wardrobe.js').Wardrobe} options.wardrobe
 * @param {Map<string, number>} [options.before] which slot each had
 * @returns {{ people: object[], places: Map<string, number> }} `people` as `slots`, in their order
 */
export function namedPlace({ slots, document, rules, wardrobe, before = new Map() }) {
  const seen = document.residents.filter(isSeen), places = new Map(), free = new Set(slots.keys());
  const take = (resident, index) => { places.set(resident.id, index); free.delete(index); };
  const suited = (resident, index) => slots[index].post === null || slots[index].post === postOf(resident);
  for (const resident of seen) if (before.has(resident.id) && free.has(before.get(resident.id)) && suited(resident, before.get(resident.id))) take(resident, before.get(resident.id));
  for (const resident of seen) {
    if (places.has(resident.id)) continue;
    const post = postOf(resident), index = [...free].find((slot) => post !== null && slots[slot].post === post) ?? [...free].find((slot) => slots[slot].post === null);
    if (index !== undefined) take(resident, index);
  }

  const { residentProfessions: professions = [] } = resolveSceneRecipe({ loreRealm: rules.realm, cultureKey: rules.people }), people = [...slots];
  for (const resident of seen) {
    const index = places.get(resident.id);
    if (index === undefined) continue;
    const person = simulatedPerson(resident, document), race = wardrobe.raceOf(person.ancestry) ?? slots[index].race, seed = seedOf(resident.id);
    const trade = dress({ slot: slots[index], who: { race, sex: person.sex, role: person.role, sector: resident.workplace?.sector }, seed, realm: rules.realm, professions, wardrobe });
    people[index] = { ...slots[index], id: resident.id, race, trade, seed, person, professionTitle: titleOf(resident.profession ?? resident.role) };
  }
  return { people, places };
}
