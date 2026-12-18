/** Whole numbers between 0 and `count`, one for each `salt`, always the same for a seed. */
const draw = (seed, salt, count) => Math.floor((Math.imul(seed ^ Math.imul(salt, 0x9e3779b1), 0x85ebca6b) >>> 0) / 2 ** 32 * count);

/** Decides what a person looks like from config/mock-people.yaml: the same person, the same look. */
export class Wardrobe {
  /** @param {object} config */
  constructor({ assets, races, kin, outfits, folk, models, bandits }) {
    Object.assign(this, { assets, races, kin, outfits, folk, models, bandits });
    for (const [trade, outfit] of Object.entries(outfits)) if (!outfit.body) throw new Error(`Mock people: the outfit of ${trade} needs a body.`);
    for (const trade of bandits ? [bandits.chief.outfit, bandits.avenger.outfit, ...bandits.outfits] : []) if (!outfits[trade]) throw new Error(`Mock people: the bandits have no outfit "${trade}".`);
    for (const [realm, trades] of Object.entries(folk)) for (const trade of trades) if (!outfits[trade]) throw new Error(`Mock people: the folk of ${realm} have no outfit "${trade}".`);
  }

  /** Whether there are clothes for a trade. */
  knows(trade) {
    return Object.hasOwn(this.outfits, trade);
  }

  /** A race of the simulator's as it is drawn here, or null where it is not known. */
  raceOf(ancestry) {
    return Object.hasOwn(this.races, ancestry) ? ancestry : this.kin[ancestry] ?? null;
  }

  /** Whether there are clothes for a trade that somebody of a race and a sex, where it is known, would wear. */
  suits(trade, { race, sex }) {
    if (!this.knows(trade)) return false;
    const outfit = this.outfits[trade];
    return [undefined, race].includes(outfit.race) && (!sex || [undefined, sex].includes(outfit.sex));
  }

  /** What somebody without a trade to show wears in a realm. */
  plain(realm, seed, who) {
    const folk = this.folk[realm] ?? this.folk.anywhere, fitting = folk.filter((trade) => this.suits(trade, who)), worn = fitting.length ? fitting : folk;
    return worn[seed % worn.length];
  }

  /**
   * @param {{ race: string, trade: string, seed: number }} person
   * @returns {{ key: string, race: object, outfit: object, head: string, cloth: string, trim: string, hair: string, skin: string, height: number }}
   *   `key` is shared by all who can be drawn as one geometry
   */
  look({ race: wanted, trade, seed }) {
    const outfit = this.outfits[trade], own = outfit?.race ?? wanted, name = Object.hasOwn(this.races, own) ? own : this.kin[own], race = this.races[name];
    if (!race || !outfit) throw new Error(`Mock people: no ${wanted} ${trade}.`);
    const pick = (list, salt) => list?.[draw(seed, salt, list.length)] ?? '#808080', head = pick(outfit.heads ?? race.heads, 1), [low, high] = race.height;
    return {
      key: `${name}/${trade}/${head}`, race, outfit, head, gesture: outfit.gesture ?? null,
      cloth: pick(outfit.cloth, 2), trim: pick(outfit.trim, 3), hair: pick(race.hair, 4), skin: pick(race.skin, 5),
      height: low + (high - low) * draw(seed, 6, 1001) / 1000,
    };
  }
}

/** One of `{ name: share }` for a seed, by its share. */
export function drawn(shares, seed, salt = 11) {
  const rows = Object.entries(shares), total = rows.reduce((sum, [, share]) => sum + share, 0);
  let left = draw(seed, salt, 10000) / 10000 * total;
  return (rows.find(([, share]) => (left -= share) < 0) ?? rows.at(-1))[0];
}
