/** Whole numbers between 0 and `count`, one for each `salt`, always the same for a seed. */
const draw = (seed, salt, count) => Math.floor((Math.imul(seed ^ Math.imul(salt, 0x9e3779b1), 0x85ebca6b) >>> 0) / 2 ** 32 * count);

/** Decides who wears what from config/people.yaml: the same person, the same clothes. */
export class Wardrobe {
  /** @param {object} config */
  constructor({ races, kin, outfits, folk, champions, bandits }) {
    Object.assign(this, { races, kin, outfits, folk, champions, bandits });
    const known = (whose, trades) => { for (const trade of trades) if (!outfits[trade]) throw new Error(`People: ${whose} have no outfit "${trade}".`); };
    if (bandits) known('the bandits', [bandits.chief.outfit, bandits.avenger.outfit, ...bandits.outfits]);
    for (const [realm, trades] of Object.entries(folk)) known(`the folk of ${realm}`, trades);
    known('the champions', Object.values(champions));
  }

  /** Whether there are clothes for a trade. */
  knows(trade) {
    return Object.hasOwn(this.outfits, trade);
  }

  /** A race of the simulator's as it is known here, or null where it is not known. */
  raceOf(ancestry) {
    return this.races.includes(ancestry) ? ancestry : this.kin[ancestry] ?? null;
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
}

/** One of `{ name: share }` for a seed, by its share. */
export function drawn(shares, seed, salt = 11) {
  const rows = Object.entries(shares), total = rows.reduce((sum, [, share]) => sum + share, 0);
  let left = draw(seed, salt, 10000) / 10000 * total;
  return (rows.find(([, share]) => (left -= share) < 0) ?? rows.at(-1))[0];
}
