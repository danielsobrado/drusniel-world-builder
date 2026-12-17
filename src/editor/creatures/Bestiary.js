import { beastGeometry } from './beastGeometry.js';

const TEMPERS = new Set(['shy', 'calm', 'fierce']), GAITS = new Set(['trot', 'hop', 'scuttle']);
const draw = (seed, salt, count) => Math.floor((Math.imul(seed ^ Math.imul(salt, 0x9e3779b1), 0xc2b2ae35) >>> 0) / 2 ** 32 * count);

/** The animals of config/wildlife.yaml: what each kind looks like and who lives where. */
export class Bestiary {
  /** @param {object} config */
  constructor(config) {
    this.config = config;
    this.species = config.species;
    for (const [name, { temper, gait, coat, notice, leash, life, bite }] of Object.entries(this.species)) {
      if (!TEMPERS.has(temper) || !GAITS.has(gait) || !coat?.length || !(notice > 0) || !(life > 0) || (temper === 'fierce' && !(leash > notice && bite?.length === 2))) throw new Error(`Wildlife: ${name} needs a temper, a gait, a coat, life, how near it notices, and a leash and a bite if it is fierce.`);
    }
    for (const { biomes, of } of [...config.herds, ...config.dens]) for (const name of Object.keys(of)) if (!this.species[name]) throw new Error(`Wildlife: no "${name}" for the biomes ${biomes}.`);
    for (const name of Object.keys(config.towns.of)) if (!this.species[name]) throw new Error(`Wildlife: no "${name}" for the towns.`);
  }

  /** For a `Crowd`: one animal's dyes and size. */
  look(name, seed) {
    const { plan, coat } = this.species[name], [back, belly, mane = back] = coat[draw(seed, 1, coat.length)];
    return { key: name, plan, cloth: back, trim: belly, hair: mane, skin: belly, height: 0.9 + draw(seed, 2, 1001) / 1000 * 0.2 };
  }

  /** What a player calls it: "Winter wolf". */
  static nameOf(key) {
    const words = key.replace(/([A-Z])/g, ' $1').toLowerCase();
    return words[0].toUpperCase() + words.slice(1);
  }

  static geometryOf = ({ plan }) => beastGeometry(plan);

  /** Who lives at a place: `{ name, count }`, or null where nobody does. @param {'herds'|'dens'} where */
  livingAt(where, biome, seed) {
    const row = this.config[where].find(({ biomes }) => biomes.includes(biome));
    if (!row) return null;
    const rows = Object.entries(row.of);
    let left = draw(seed, 3, 10000) / 10000 * rows.reduce((sum, [, [share]]) => sum + share, 0);
    const [name, [, least, most]] = rows.find(([, [share]]) => (left -= share) < 0) ?? rows.at(-1);
    return { name, count: least + draw(seed, 4, most - least + 1) };
  }

  /** The animals of a town, by name. */
  inTown(seed) {
    const { perTown: [least, most], of } = this.config.towns, rows = Object.entries(of), total = rows.reduce((sum, [, share]) => sum + share, 0);
    return Array.from({ length: least + draw(seed, 5, most - least + 1) }, (_, index) => {
      let left = draw(seed + index * 7919, 6, 10000) / 10000 * total;
      return (rows.find(([, share]) => (left -= share) < 0) ?? rows.at(-1))[0];
    });
  }
}
