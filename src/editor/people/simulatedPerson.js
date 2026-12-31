/**
 * The World Simulator's people as the game shows them, in the streets above and in the cities below: who they are, of
 * which race, and in what clothes.
 */

/**
 * Where they work, as the `role` of a realm's professions (config/visual-identity.yaml). Healers, innkeepers and others in
 * services have no outfit of their own and wear what people wear there.
 */
const ROLES = Object.freeze({
  security: ['defense', 'military'], trade: ['trade', 'logistics'], crafts: ['craft', 'industry'], agriculture: ['agriculture', 'pastoral', 'gathering'], extraction: ['mining', 'gathering'],
});

export function seedOf(id) {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index += 1) hash = Math.imul(hash ^ id.charCodeAt(index), 16777619);
  return hash >>> 0;
}

export const titleOf = (text) => (text ? text.replace(/(^|\s)\S/g, (letter) => letter.toUpperCase()) : 'Town Resident');

/** The others of somebody's household, as far as their town's document names them. */
const householdOf = ({ id, householdId }, { residents = [] }) => (householdId
  ? residents.filter((other) => other.householdId === householdId && other.id !== id).map(({ name, family, age }) => ({ name: `${name} ${family}`, age })) : []);

/** What the game keeps of somebody in an export document (WorldSimRoster). */
export function simulatedPerson(resident, document) {
  return {
    name: `${resident.name} ${resident.family}`, profession: resident.profession, role: resident.role, sex: resident.sex ?? null, ancestry: resident.identity?.ancestryId ?? null,
    workplace: resident.workplace?.name ?? null, mood: resident.mood, hooks: resident.hooks,
    age: resident.age ?? null, town: document.name ?? null, household: householdOf(resident, document),
    introduction: resident.introduction?.text ?? null, greeting: resident.greeting ?? null, regard: resident.regard ?? null, scenario: document.scenarioName, date: document.date,
  };
}

/** Children are not seen until there is a child model. */
export const isSeen = ({ role }) => role !== 'child';

/** Trades of a realm somebody's work comes near to, of those with clothes that fit their race. */
export function tradesFor({ role, sector, race, sex }, professions, wardrobe) {
  const roles = ROLES[role === 'trader' ? 'trade' : sector] ?? [];
  return professions.filter((profession) => roles.includes(profession.role) && wardrobe.suits(profession.id, { race, sex })).map(({ id }) => id);
}
