import { OPENING_RULES } from './OpeningRules.generated.js';
import { along, gapTo } from './faceShapes.js';

/** Level enough to step from a walk through a door. */
const STEP = 0.15;
const TOUCH = 1e-6;

/**
 * Everything on one face of a building while it is being planned. What it stands by goes down first (its doors, then
 * ribs, stairs, balconies, chimneys), and each window asks for its place after that: it gets it, or the nearest that
 * is free, or is left out. So nothing generated crosses a door or a window, whatever the seed.
 *
 * An opening is `{ kind: 'door'|'window', u, v, width, height, rim? }`: its middle along the face, its foot, its
 * clear size, and how far its frame reaches beyond that. The rules are config/opening-rules.yaml.
 */
export class FaceLedger {
  /** @param {{ width: number, height: number, closed?: boolean }} face `closed`: it runs round and meets itself */
  constructor({ width, height, closed = false }, rules = OPENING_RULES) {
    Object.assign(this, { width, height, closed, rules });
    this.openings = [];
    this.solids = [];
    this.walks = [];
  }

  static boxOf({ u, v, width, height, rim = 0 }, kind) {
    return [u - width / 2 - rim, kind === 'door' ? v : v - rim, u + width / 2 + rim, v + height + rim];
  }

  /** Whether a solid shape stands over any of an opening. */
  static meets(shape, opening) {
    return gapTo(shape, FaceLedger.boxOf(opening, opening.kind)) < -TOUCH;
  }

  #gap(shape, box) {
    const gap = gapTo(shape, box);
    return this.closed ? Math.min(gap, gapTo(along(shape, this.width), box), gapTo(along(shape, -this.width), box)) : gap;
  }

  /** Whether a shape keeps off every opening made so far. */
  clear(shape) {
    return this.openings.every(opening => this.#gap(shape, FaceLedger.boxOf(opening, opening.kind)) >= -TOUCH);
  }

  /** Puts something solid on the face; refused, with nothing changed, where it would cross an opening. */
  build(shape) {
    if (!this.clear(shape)) return false;
    this.solids.push(shape);
    return true;
  }

  /** A floor to stand on before the face, from `from` to `to` along it at height `v`. */
  walk({ from, to, v }) {
    this.walks.push({ from, to, v });
  }

  /** Why an opening may not be made, or null when it may. `floor` is the height of the storey it belongs to. */
  refusal(opening, floor = 0) {
    const { kind, u, v, width, height } = opening, rules = this.rules, own = rules[kind], box = FaceLedger.boxOf(opening, kind);
    if (width < own.width - TOUCH || height < own.height - TOUCH) return 'too small';
    if (!this.closed && (box[0] < -this.width / 2 + rules.edge - TOUCH || box[2] > this.width / 2 - rules.edge + TOUCH)) return 'off the wall';
    if (box[3] > this.height + TOUCH || box[1] < -TOUCH) return 'off the wall';
    if (kind === 'window' && v < floor + own.sill - TOUCH) return 'too low';
    if (kind === 'door' && v > own.threshold && !this.walks.some(walk => Math.abs(walk.v - v) <= STEP
      && walk.from <= u - width / 2 + TOUCH && walk.to >= u + width / 2 - TOUCH)) return 'no floor before it';
    if (this.openings.some(other => this.#gap({ box: FaceLedger.boxOf(other, other.kind) }, box) < rules.apart - TOUCH)) return 'too close to another';
    if (this.solids.some(solid => this.#gap(solid, box) < -TOUCH)) return 'behind something solid';
    return null;
  }

  /**
   * Makes an opening where it is asked for, or as near as the rules allow.
   * @param {{ floor?: number, within?: number[], reach?: number }} [place] its storey's floor, the box `[u0, v0, u1, v1]`
   *   it stays inside, and how far along the wall it may move beyond the usual steps
   * @returns {?object} the opening as it was made, or null when there is no room for it
   */
  cut(opening, { floor = 0, within = null, reach = 0 } = {}) {
    for (const { size, up, aside } of [...steps(this.rules.fit), ...farther(this.rules.fit, reach)]) {
      const tried = { ...opening, width: opening.width * size, height: opening.height * size, v: opening.kind === 'door' ? opening.v : opening.v + up, u: opening.u + aside };
      if (opening.kind === 'door' && up !== 0) continue;
      if (within && !inside(FaceLedger.boxOf(tried, tried.kind), within)) continue;
      if (this.refusal(tried, floor)) continue;
      this.openings.push(tried);
      return tried;
    }
    return null;
  }

  /** Walks with no way out onto them. */
  idleWalks() {
    return this.walks.filter(walk => !this.openings.some(({ kind, u, v }) => kind === 'door' && Math.abs(walk.v - v) <= STEP && u > walk.from && u < walk.to));
  }
}

/** Moves along the wall alone, past the usual steps and out to `reach`. */
function farther({ along: usual }, reach) {
  const pace = Math.max(...usual);
  if (!(pace > 0)) return [];
  return Array.from({ length: Math.floor(reach / pace) }, (_, index) => pace * (index + 1)).flatMap(aside => [{ size: 1, up: 0, aside }, { size: 1, up: 0, aside: -aside }]);
}

const inside = ([a0, b0, a1, b1], [u0, v0, u1, v1]) => a0 >= u0 - TOUCH && b0 >= v0 - TOUCH && a1 <= u1 + TOUCH && b1 <= v1 + TOUCH;

const ordered = new WeakMap();
/** Every way of moving an opening, the least change first. */
function steps(fit) {
  if (!ordered.has(fit)) {
    const cost = ({ size, up, aside }) => (1 - size) * 2 + Math.abs(up) + Math.abs(aside);
    ordered.set(fit, fit.sizes.flatMap(size => fit.up.flatMap(up => fit.along.map(aside => ({ size, up, aside })))).sort((a, b) => cost(a) - cost(b)));
  }
  return ordered.get(fit);
}
