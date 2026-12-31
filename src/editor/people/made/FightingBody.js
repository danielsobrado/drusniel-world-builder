import { blowOf } from '../../combat/swing.js';

/** Seconds somebody on the move is thrown off their stride by a hit; whoever stands takes all of it. */
const STAGGER = 0.35;
/** How far a body goes into the ground while it is taken away, as a share of its height. */
const SINKS = 0.3;

/** The moment of the library's `strike` for a place in the round of `swing`: drawn back and landing with it. */
export function strikeAt(round, { drawn, lands }) {
  const { drawing, falling, recovering } = blowOf(round);
  return drawn * drawing + (lands - drawn) * falling + (1 - lands) * recovering;
}

/**
 * Shows on a person of the library what `NpcSystem` says of their fight. It decides nothing: blows land, and people are
 * hurt and slain, whether or not they are seen.
 */
export class FightingBody {
  #since = Infinity;

  /** @param {object} figure a `CrowdPerson` @param {number} height @param {{ drawn: number, lands: number }} blow of the library */
  constructor(figure, height, blow) {
    Object.assign(this, { figure, height, blow });
  }

  /**
   * @param {{ swing: ?number, fallen: number, struck: number, shown: number }} fight where in a blow they are, seconds since they
   *   were slain and since they were last hit, and how much of a body is left
   * @param {boolean} moving
   * @returns {boolean} whether that is what is seen of them
   */
  show({ swing, fallen, struck, shown }, moving) {
    const { figure } = this, hit = struck < this.#since;
    this.#since = struck;
    if (fallen > 0) {
      figure.play('fall');
      figure.y -= (1 - shown) * SINKS * this.height;
      return true;
    }
    const strike = swing === null ? 0 : strikeAt(swing, this.blow);
    // A blow on its way is always seen, for it will land.
    if (strike === 0) {
      if (hit) figure.pose('hurt', 0);
      if (hit || (figure.doing === 'hurt' && !figure.done && !(moving && struck > STAGGER))) {
        figure.play('hurt');
        return true;
      }
    }
    if (swing === null) return false;
    figure.pose('strike', strike);
    return true;
  }
}
