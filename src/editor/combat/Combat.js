import { Fallen, Vigour } from './Vigour.js';
import { SPELL_SHAPES, metresToBody, reachOf } from './spellShapes.js';

const NOBODY = () => [];
const PLACES = ['origin', 'target', 'caster'];

/**
 * Who hurts whom: spells hurt beasts and bandits, and those hurt the player, as the chosen difficulty has it
 * (config/combat.yaml). It owns no creature: whoever keeps some hands them in through `foes`, each
 * `{ name, position, radius, height, vigour }` in render space, and asks here before it strikes.
 */
export class Combat {
  #strikes = [];
  #nextBlow = 0;

  /**
   * @param {object} options
   * @param {object} options.config
   * @param {import('../player/PlayerVitals.js').PlayerVitals} options.vitals
   * @param {string} options.level id of the difficulty
   * @param {?import('./SlainPeople.js').SlainPeople} [options.slainPeople] foes with a name (`record.person`) stay dead for good
   * @param {(foe: object) => void} [options.onFoeHurt]
   * @param {(blow: { harm: number, by: string }) => void} [options.onPlayerHurt]
   */
  constructor({ config, vitals, level, slainPeople = null, onFoeHurt = () => {}, onPlayerHurt = () => {} }) {
    for (const [page, spells] of Object.entries(config.spells)) for (const [id, spell] of Object.entries(spells)) {
      if (!spell.harmless && !(spell.heal > 0) && !(Object.hasOwn(SPELL_SHAPES, spell.shape) && spell.harm > 0)) throw new Error(`Combat: ${page}.${id} needs a shape and harm, or to heal, or to be harmless.`);
      if (spell.lasts && !(spell.every > 0)) throw new Error(`Combat: ${page}.${id} lasts, so it needs how often it hurts.`);
    }
    if (!config.difficulty.levels[config.difficulty.standard]) throw new Error('Combat: the standard difficulty is not one of the levels.');
    Object.assign(this, { config, vitals, slainPeople, onFoeHurt, onPlayerHurt });
    this.foes = NOBODY;
    /** Ids of the people with a name who can see the player now, `(slain) => string[]`. */
    this.witnesses = NOBODY;
    this.seconds = 0;
    this.slain = new Fallen(config.foes.returns);
    this.setLevel(level);
  }

  setLevel(id) {
    this.level = this.config.difficulty.levels[id] ?? this.config.difficulty.levels[this.config.difficulty.standard];
  }

  vigour(life) { return new Vigour(life, this.config.foes); }

  bury(id) { this.slain.add(id, this.seconds); }

  isBuried(id) { return this.slain.has(id, this.seconds) || Boolean(this.slainPeople?.has(id)); }

  /** What somebody is like just now: the difficulty sharpens fierce ones, and whoever was hit knows where the player is. */
  roused(nature, vigour) {
    const { notice } = this.level, fierce = nature.temper === 'fierce';
    if (fierce && notice === 0) return { ...nature, notice: 0 };
    if (vigour.provoked > 0) return fierce ? { ...nature, notice: Infinity, leash: nature.leash * this.config.foes.leash } : { ...nature, notice: nature.notice * 2 };
    return fierce && notice !== 1 ? { ...nature, notice: nature.notice * notice } : nature;
  }

  /** Whether one of those standing round may begin its blow. They take turns, or a pack would be the end at once. */
  mayStrike() {
    if (this.seconds < this.#nextBlow) return false;
    this.#nextBlow = this.seconds + this.config.player.between / this.level.pace;
    return true;
  }

  /** Whether somebody at `position` can touch the player at `person`: not where one stands well above the other. */
  reaches(person, position) {
    return !(Math.abs((person.y ?? position.y) - position.y) > this.config.player.above);
  }

  /** A blow lands on the player. */
  blow(harm, by) {
    const points = harm * this.level.taken;
    if (!(points > 0) || this.vitals.dead) return;
    this.vitals.applyDamage(points / this.config.player.life, undefined, by);
    this.onPlayerHurt({ harm: points, by });
  }

  /**
   * A spell has been cast, or has come down.
   * @param {'elements'|'grimoire'} page @param {string} id
   * @param {object} context from the caster, in render space
   */
  cast(page, id, context) {
    const spell = this.config.spells[page]?.[id];
    if (!spell || spell.harmless) return;
    const { origin, target } = context, flight = spell.flight ? Math.hypot(target.x - origin.x, target.y - origin.y, target.z - origin.z) / spell.flight : 0;
    const own = { ...context };
    for (const place of PLACES) if (context[place]) own[place] = { ...context[place] };
    const next = this.seconds + (spell.after ?? 0) + flight;
    this.#strikes.push({ spell, context: own, next, until: next + (spell.lasts ?? 0) });
  }

  #land({ spell, context }) {
    if (spell.heal) { this.vitals.heal(spell.heal / this.config.player.life); return; }
    for (const foe of this.foes()) {
      if (foe.vigour.slain) continue;
      const share = reachOf(spell, context, foe);
      if (share === 0) continue;
      if (foe.vigour.hurt(spell.harm * share * this.level.dealt)) {
        this.vitals.gainExperience(foe.vigour.most * this.config.player.experience);
        if (foe.record?.person) {
          foe.seenBy = this.witnesses(foe);
          this.slainPeople?.add(foe.record.id, { witnesses: foe.seenBy, trace: spell.trace ?? this.config.evidence.trace });
        }
      }
      this.onFoeHurt(foe);
    }
  }

  /** @param {number} seconds since the last call; nothing happens while the world stands still */
  update(seconds) {
    this.seconds += seconds;
    this.#strikes = this.#strikes.filter((strike) => {
      while (strike.next <= this.seconds) {
        this.#land(strike);
        strike.next += strike.spell.every ?? Infinity;
        if (strike.next > strike.until + 1e-6) return false;
      }
      return true;
    });
  }

  /** The nearest foe under the crosshair, so that a spell comes down on it and not on the ground behind. */
  aimedAt(ray, from, to) {
    let best = null;
    for (const foe of this.foes()) {
      if (foe.vigour.slain) continue;
      const metres = metresToBody(ray, foe);
      if (metres !== null && metres >= from && metres <= to && metres < (best?.metres ?? Infinity)) best = { foe, metres };
    }
    return best;
  }

  /** The origin has moved under everything (FloatingOrigin). */
  shiftWorld(x, z) {
    for (const { context } of this.#strikes) for (const place of PLACES) if (context[place]) { context[place].x -= x; context[place].z -= z; }
  }

  /** Nothing cast before goes on: the player is elsewhere. */
  clear() { this.#strikes.length = 0; }
}
