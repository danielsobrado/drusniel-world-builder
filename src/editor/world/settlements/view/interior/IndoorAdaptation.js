/** Adapt in stops, independently of camera rotation or fluctuating flames. */
export class IndoorAdaptation {
  current = 0;
  scale = 1;
  /** How far the eye has left the street behind, 0..1. */
  indoors = 0;

  constructor({ stops, enterSeconds, leaveSeconds, maxStepMs }) {
    if (![enterSeconds, leaveSeconds, maxStepMs].every(n => Number.isFinite(n) && n > 0)
      || !(Number.isFinite(stops) && stops >= 0 && stops <= 1)) throw new Error('Invalid indoor adaptation');
    Object.assign(this, { stops, enterSeconds, leaveSeconds, maxStepMs });
  }

  reset() {
    this.current = this.indoors = 0;
    this.scale = 1;
    this.last = undefined;
  }

  /** @param {number} now @param {number} amount how dim the room is, 0..1 @param {number} [inside] how far in the viewer stands, 0..1 */
  update(now, amount, inside = amount) {
    const elapsed = Math.min(this.maxStepMs, Math.max(0, now - (this.last ?? now)));
    this.last = now;
    const ease = (from, to) => {
      const next = from + (to - from) * -Math.expm1(-elapsed / ((to > from ? this.enterSeconds : this.leaveSeconds) * 1000));
      return next < 1e-6 ? 0 : next;
    };
    this.current = ease(this.current, amount * this.stops);
    this.indoors = ease(this.indoors, inside);
    this.scale = 2 ** this.current;
  }
}
