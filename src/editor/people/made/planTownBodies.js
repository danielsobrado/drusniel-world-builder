/** People drawn by `@drusniel/procedural-npc` have a kind that begins so. */
export const MADE = 'made:';

/** The sex of somebody: the simulator's, or that of their trade, or drawn from their seed. */
function isWoman({ person, trade, seed }, { wardrobe, professions }) {
  const sex = person?.sex ?? wardrobe.outfits[trade]?.sex;
  if (sex) return sex === 'female';
  return Boolean(professions[trade]?.sex ?? (seed >>> 7) & 1);
}

/**
 * Somebody as a recipe of the library, by its own rules for residents. The town has cast them already, so it says what
 * they are dressed as; `shared` leaves out age and wealth, which would give each of them a body of their own.
 */
function recipeOf(record, culture, clothes) {
  const { professions, recipeOfResident, realismRaces, anatomy, tools } = clothes, woman = isWoman(record, clothes);
  return recipeOfResident({ id: record.id, sex: woman ? 'female' : 'male', identity: { ancestryId: record.race } }, culture, {
    // A country's everyday wear is not known there, and theirs is that of anybody.
    profession: Object.hasOwn(professions, record.trade) ? record.trade : woman ? 'matron' : 'neighbour',
    revision: realismRaces.includes(record.race) ? 4 : anatomy.includes(record.race) ? 3 : 2,
    tool: tools[record.profession],
    shared: true,
  });
}

/** Bodies to each group of people alike: one, and then more where most people share one, up to `most` in all. */
function shareOut(groups, most) {
  const shares = groups.slice(0, most).map((group) => ({ group, bodies: 1 }));
  for (let left = most - shares.length; left > 0; left -= 1) {
    const [fullest] = shares.filter(({ group, bodies }) => group.length > bodies).sort((a, b) => b.group.length / b.bodies - a.group.length / a.bodies);
    if (!fullest) break;
    fullest.bodies += 1;
  }
  return shares;
}

/**
 * Who in a town is drawn by the library, and whose body they have. A body costs two draw calls, so there are `bodies` at
 * most: people of one race, sex and trade share them and keep colours of their own. Where there are more trades than
 * bodies, the rarest are dressed as others of their race and sex. Races the library lacks stay as
 * they were, and so does whoever can be fought unless `fighters`.
 *
 * @param {object[]} records from `castTown`
 * @param {{ key: string, culture: string, anatomy?: string[], realismRaces?: string[], tools?: object, bodies: number, fighters?: boolean, wardrobe: import('../Wardrobe.js').Wardrobe, library: { RACE_IDS: string[], CULTURE_IDS: string[], PROFESSIONS: object, recipeOfResident: Function } }} town
 * @returns {object[]} the records; `made` of those the library draws has the `plan` of their town, which is its `bodies` and
 *   `people` as recipes, and says which of them are their own
 */
export function planTownBodies(records, { key, culture, anatomy = [], realismRaces = [], tools = {}, bodies: most, fighters = false, wardrobe, library }) {
  if (!library.CULTURE_IDS.includes(culture)) return records;
  const clothes = { wardrobe, anatomy, realismRaces, tools, professions: library.PROFESSIONS, recipeOfResident: library.recipeOfResident }, groups = new Map();
  for (const record of records) {
    if ((record.hostile && !fighters) || !record.trade || !library.RACE_IDS.includes(record.race)) continue;
    const recipe = recipeOf(record, culture, clothes), kin = `${recipe.race}:${recipe.sexPresentation}`, alike = `${kin}:${recipe.context.profession}:${recipe.overrides?.wear.right ?? ''}`;
    if (!groups.has(alike)) groups.set(alike, Object.assign([], { alike, kin }));
    groups.get(alike).push({ record, recipe });
  }
  const sorted = [...groups.values()].sort((a, b) => b.length - a.length || (a.alike < b.alike ? -1 : 1)), shares = shareOut(sorted, most);
  const bodies = [], people = [], plan = { bodies, people }, made = new Map();
  const seat = ({ record, recipe }, body) => {
    made.set(record, { ...record, kind: `${MADE}${key}`, made: { plan, body, colours: people.push(recipe) - 1, gesture: wardrobe.outfits[record.trade]?.gesture ?? null } });
  };
  for (const share of shares) {
    share.first = bodies.length;
    bodies.push(...share.group.slice(0, share.bodies).map(({ recipe }) => recipe));
    share.group.forEach((one, index) => seat(one, share.first + index % share.bodies));
  }
  for (const group of sorted.slice(shares.length)) {
    const kin = shares.find((share) => share.group.kin === group.kin);
    if (kin) group.forEach((one, index) => seat(one, kin.first + index % kin.bodies));
  }
  return records.map((record) => made.get(record) ?? record);
}
