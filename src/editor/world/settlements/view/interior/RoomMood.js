/** Traced light alone, as the bounce was measured. */
export const NEUTRAL_MOOD = Object.freeze({ fill: 0, bounce: 1, fire: Object.freeze([1, 1, 1]), daylight: 1 });

const KEYS = Object.keys(NEUTRAL_MOOD);

function validateRow(name, row) {
  for (const [key, value] of Object.entries(row)) {
    const values = key === 'fire' ? value : [value];
    if (!KEYS.includes(key) || !Array.isArray(values) || values.length !== (key === 'fire' ? 3 : 1)
      || !values.every(v => Number.isFinite(v) && v >= 0)) throw new Error(`Invalid interior mood ${name}: ${key}`);
  }
}

export function validateMoods({ default: base, realms, kinds }) {
  if (!KEYS.every(key => Object.hasOwn(base, key))) throw new Error('Incomplete default interior mood');
  validateRow('default', base);
  for (const rows of [realms, kinds]) for (const [name, row] of Object.entries(rows)) validateRow(name, row);
}

/**
 * The light of one room: the default row, multiplied by what its area and its use change.
 * @param {object} moods rows from config/interior-moods.yaml
 * @param {?string} realm the settlement's lore realm @param {string} kind the building's kind
 */
export function roomMood({ default: base, realms, kinds }, realm, kind) {
  const rows = [[realms, realm], [kinds, kind]].filter(([table, name]) => Object.hasOwn(table, name)).map(([table, name]) => table[name]);
  const scaled = key => rows.reduce((value, row) => value * (row[key] ?? 1), base[key]);
  return {
    fill: Math.min(1, scaled('fill')),
    bounce: scaled('bounce'),
    fire: base.fire.map((value, channel) => rows.reduce((product, row) => product * (row.fire?.[channel] ?? 1), value)),
    daylight: scaled('daylight'),
  };
}

/** `gain` scales an opening without changing its strength, which decides what is tested for shadow. */
export function moodLights(lights, { fire, daylight }) {
  return lights.map(light => light.sky ? { ...light, gain: daylight }
    : { ...light, color: light.color.map((value, channel) => value * fire[channel]) });
}
