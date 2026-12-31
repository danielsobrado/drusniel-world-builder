/** Adapt in stops, independently of camera rotation or fluctuating flames. */
export class IndoorAdaptation {
  current = 0;
  scale = 1;

  constructor({ stops, enterSeconds, leaveSeconds, maxStepMs }) {
    if (![enterSeconds, leaveSeconds, maxStepMs].every(n => Number.isFinite(n) && n > 0)
      || !(Number.isFinite(stops) && stops >= 0 && stops <= 1)) throw new Error('Invalid indoor adaptation');
    Object.assign(this, { stops, enterSeconds, leaveSeconds, maxStepMs });
  }

  reset() {
    this.current = 0;
    this.scale = 1;
    this.last = undefined;
  }

  update(now, amount) {
    const elapsed = Math.min(this.maxStepMs, Math.max(0, now - (this.last ?? now)));
    this.last = now;
    const target = amount * this.stops;
    const seconds = target > this.current ? this.enterSeconds : this.leaveSeconds;
    this.current += (target - this.current) * -Math.expm1(-elapsed / (seconds * 1000));
    if (this.current < 1e-6) this.current = 0;
    this.scale = 2 ** this.current;
  }
}
