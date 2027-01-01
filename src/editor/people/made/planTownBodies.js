/** The sex of somebody: the simulator's, or that of their trade, or drawn from their seed. */
function isWoman({ person, trade, seed }, { wardrobe, professions }) {
  const sex = person?.sex ?? wardrobe.outfits[trade]?.sex;
  if (sex) return sex === 'female';
  return Boolean(professions[trade]?.sex ?? (seed >>> 7) & 1);
}

/** Their race as the library knows it. Some trades belong to one people, whoever was drawn for it. */
const raceIn = ({ race, trade }, wardrobe) => wardrobe.outfits[trade]?.race ?? wardrobe.raceOf(race);

/**
 * Somebody as a recipe of the library, by its own rules for residents. The town has cast them already, so it says what
 * they are dressed as; `shared` leaves out age and wealth, which would give each of them a body of their own.
 */
function recipeOf(record, culture, clothes) {
  const { professions, recipeOfResident, realismRaces, anatomy, tools } = clothes, woman = isWoman(record, clothes), race = raceIn(record, clothes.wardrobe);
  return recipeOfResident({ id: record.id, sex: woman ? 'female' : 'male', identity: { ancestryId: race } }, culture, {
    // A country's everyday wear is not known there, and theirs is that of anybody.
    profession: Object.hasOwn(professions, record.trade) ? record.trade : woman ? 'matron' : 'neighbour',
    revision: realismRaces.includes(race) ? 4 : anatomy.includes(race) ? 3 : 2,
    tool: tools[record.profession],
    shared: true,
  });
}

/**
 * Bodies to each group of people alike, the largest group first: one to every race and sex, so that nobody is without,
 * then one to every trade, and then more where most people share one, up to `most` in all.
 */
function shareOut(groups, most) {
  const kins = new Set(), first = groups.filter(({ kin }) => !kins.has(kin) && kins.add(kin));
  const shares = [...new Set([...first, ...groups])].slice(0, Math.max(most, first.length)).map((group) => ({ group, bodies: 1 }));
  for (let left = most - shares.length; left > 0; left -= 1) {
    const [fullest] = shares.filter(({ group, bodies }) => group.length > bodies).sort((a, b) => b.group.length / b.bodies - a.group.length / a.bodies);
    if (!fullest) break;
    fullest.bodies += 1;
  }
  return shares;
}

/**
 * Whose body everybody in a town has. A body costs two draw calls, so there are about `bodies`: people of one race, sex and
 * trade share them and keep colours of their own. Where there are more trades than bodies, the rarest are dressed as others
 * of their race and sex. Only more races and sexes than `bodies` take more.
 *
 * @param {object[]} records from `castTown`
 * @param {{ key: string, culture: string, anatomy?: string[], realismRaces?: string[], tools?: object, bodies: number, wardrobe: import('../Wardrobe.js').Wardrobe, library: { PROFESSIONS: object, recipeOfResident: Function } }} town
 * @returns {object[]} the records, each `made` with the `plan` of their town, which is its `bodies` and `people` as recipes,
 *   and which of them are their own. `kind` is the same for all of a town
 */
export function planTownBodies(records, { key, culture, anatomy = [], realismRaces = [], tools = {}, bodies: most, wardrobe, library }) {
  const clothes = { wardrobe, anatomy, realismRaces, tools, professions: library.PROFESSIONS, recipeOfResident: library.recipeOfResident }, groups = new Map();
  for (const record of records) {
    const recipe = recipeOf(record, culture, clothes), kin = `${recipe.race}:${recipe.sexPresentation}`, alike = `${kin}:${recipe.context.profession}:${recipe.overrides?.wear.right ?? ''}`;
    if (!groups.has(alike)) groups.set(alike, Object.assign([], { alike, kin }));
    groups.get(alike).push({ record, recipe });
  }
  const sorted = [...groups.values()].sort((a, b) => b.length - a.length || (a.alike < b.alike ? -1 : 1)), shares = shareOut(sorted, most);
  const bodies = [], people = [], plan = { bodies, people }, made = new Map();
  const seat = ({ record, recipe }, body) => {
    made.set(record, { ...record, race: recipe.race, kind: key, made: { plan, body, colours: people.push(recipe) - 1, gesture: wardrobe.outfits[record.trade]?.gesture ?? null } });
  };
  for (const share of shares) {
    share.first = bodies.length;
    bodies.push(...share.group.slice(0, share.bodies).map(({ recipe }) => recipe));
    share.group.forEach((one, index) => seat(one, share.first + index % share.bodies));
  }
  for (const group of sorted.filter((one) => !shares.some((share) => share.group === one))) {
    const kin = shares.find((share) => share.group.kin === group.kin);
    group.forEach((one, index) => seat(one, kin.first + index % kin.bodies));
  }
  return records.map((record) => made.get(record));
}
