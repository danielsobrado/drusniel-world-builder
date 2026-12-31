/** The life of a beast or bandit: what is left of it, whether a hit has roused it and how long ago that was, and how long it has lain slain. */
export class Vigour {
  /** @param {number} most points of life @param {{ provoked: number, heals: number }} rules `foes` of config/combat.yaml */
  constructor(most, rules) {
    Object.assign(this, { most, left: most, rules, provoked: 0, struck: Infinity, fallen: 0 });
  }

  get slain() {
    return this.left <= 0;
  }

  /** @returns {boolean} whether this was the end of it */
  hurt(harm) {
    if (this.slain || !(harm > 0)) return false;
    this.left = Math.max(0, this.left - harm);
    this.provoked = this.rules.provoked;
    this.struck = 0;
    return this.slain;
  }

  /** Time goes by: wounds close once it has calmed down, a body lies on. */
  pass(seconds) {
    if (this.slain) { this.fallen += seconds; return; }
    this.struck += seconds;
    this.provoked = Math.max(0, this.provoked - seconds);
    if (this.provoked === 0) this.left = Math.min(this.most, this.left + this.most * this.rules.heals * seconds);
  }
}

/** Who has been slain, until others take their place. */
export class Fallen {
  #until = new Map();

  constructor(seconds) { this.seconds = seconds; }

  add(id, now) { this.#until.set(id, now + this.seconds); }

  has(id, now) {
    if (!this.#until.has(id)) return false;
    if (this.#until.get(id) > now) return true;
    this.#until.delete(id);
    return false;
  }
}
