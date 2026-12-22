/**
 * Vegetation response V08: distant meadow card reach from proven visibility
 * (docs/plans/vegetation/vegetation-lighting-and-motion-2026-12-18.md).
 *
 * Once per view update the controller takes what the view knows about the camera's
 * sightlines and returns a reach factor. Each reduction needs its own proof:
 *
 *   forest    valid canopy ≥ 0.8 AND the requested outer band is occluded
 *   fog       transmittance at the proposed cutoff ≤ 0.02
 *   town      exterior occlusion hides the cutoff
 *   enclosed  the indoor controller certifies no exterior sightline
 *
 * A missing signal is never proof (canopy alone never reduces anything). The minimum
 * eligible factor wins; the caller takes the minimum with the existing regional limit,
 * never a product. A reduction starts only after `enterSeconds` of continuous eligibility
 * and releases after `restoreSeconds`; a vista, open portal, teleport, fast turn or pending
 * exit restores full reach at once. The factor moves over `transitionSeconds`.
 */
export const FOREST_CANOPY = 0.8;
export const FOG_TRANSMITTANCE = 0.02;

/** The eligible reductions and their factors for one set of signals. */
export function eligibleCardReductions(signals, cards) {
  const reasons = [];
  if (Number.isFinite(signals.canopy) && signals.canopy <= 1 && signals.canopy >= FOREST_CANOPY && signals.outerBandOccluded === true) {
    reasons.push(['forest', cards.forest]);
  }
  if (Number.isFinite(signals.fogTransmittance) && signals.fogTransmittance >= 0 && signals.fogTransmittance <= FOG_TRANSMITTANCE) reasons.push(['fog', cards.fog]);
  if (signals.townCutoffHidden === true) reasons.push(['town', cards.town]);
  if (signals.noExteriorSightline === true) reasons.push(['enclosed', cards.enclosed]);
  return reasons;
}

export class CardVisibilityReach {
  /** @param {() => object} cards the live `cards` settings group */
  constructor(cards) {
    this.cards = cards;
    this.factor = 1;
    this.target = 1;
    this.reason = 'none';
    this.pendingReason = null;
    this.eligibleSeconds = 0;
    this.ineligibleSeconds = 0;
    this.stats = { updates: 0, eligible: 0, immediateRestores: 0, reductions: 0 };
  }

  /**
   * @param {number} dt seconds since the last update
   * @param {object} signals see the module comment; `restoreNow` for an immediate restore
   * @returns {number} the reach factor in (0, 1]
   */
  update(dt, signals = {}) {
    const cards = this.cards();
    const step = Math.max(0, Number.isFinite(dt) ? dt : 0);
    this.stats.updates++;
    if (signals.restoreNow) {
      this.stats.immediateRestores++;
      this.pendingReason = null;
      this.eligibleSeconds = 0;
      this.ineligibleSeconds = 0;
      this.target = 1;
      this.factor = 1;
      this.reason = 'restore';
      return this.factor;
    }
    const reductions = eligibleCardReductions(signals, cards);
    if (reductions.length) {
      this.stats.eligible++;
      const [reason, factor] = reductions.reduce((best, entry) => (entry[1] < best[1] ? entry : best));
      if (reason !== this.pendingReason) this.eligibleSeconds = 0;
      this.pendingReason = reason;
      this.eligibleSeconds += step;
      this.ineligibleSeconds = 0;
      if (this.eligibleSeconds >= cards.enterSeconds) {
        if (factor < this.target) this.stats.reductions++;
        this.target = factor;
        this.reason = reason;
      }
    } else {
      this.pendingReason = null;
      this.eligibleSeconds = 0;
      this.ineligibleSeconds += step;
      if (this.ineligibleSeconds >= cards.restoreSeconds) {
        this.target = 1;
        this.reason = 'none';
      }
    }
    const rate = step / Math.max(cards.transitionSeconds, 1e-3);
    this.factor = this.factor < this.target
      ? Math.min(this.target, this.factor + rate)
      : Math.max(this.target, this.factor - rate);
    return this.factor;
  }
}

/**
 * Card reach with tile membership quantized: the fade follows the continuous distance,
 * while the set of card tiles changes only at tile boundaries (never below the completed
 * overlap plus one tile), so the layout is rebuilt only when membership changes.
 */
export function quantizedCardReach({ base, factor, fadeIn, tileSize }) {
  const minimum = fadeIn + tileSize;
  const distance = Math.min(base, Math.max(minimum, base * factor));
  const membership = Math.min(base, Math.max(minimum, Math.ceil(distance / tileSize) * tileSize));
  return { distance, membership };
}

/**
 * The regional limit and the proven-visibility factor together, the smaller winning. Only the
 * visibility part is quantized: the regional limit already bounds membership exactly, and rounding
 * it up would submit a ring of tiles that have wholly faded out.
 */
export function visibleCardReach({ base, regionalFactor, visibilityFactor, fadeIn, tileSize }) {
  const regional = Math.min(base, Math.max(fadeIn + tileSize, base * regionalFactor));
  const visible = quantizedCardReach({ base, factor: visibilityFactor, fadeIn, tileSize });
  return { distance: Math.min(regional, visible.distance), membership: Math.min(regional, visible.membership) };
}
