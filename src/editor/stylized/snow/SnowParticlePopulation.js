const RECOVERY_SECONDS = 1;

export class SnowParticlePopulation {
  constructor(capacity) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) throw new RangeError('Invalid snow particle capacity');
    this.capacity = capacity;
    this.target = capacity;
    this.live = 0;
  }

  request(count) {
    this.target = Number.isFinite(count) ? Math.min(this.capacity, Math.max(0, Math.floor(count))) : this.capacity;
    // Retired indices must be reinitialized even if the budget recovers before the next step.
    this.live = Math.min(this.live, this.target);
  }

  next(dt) {
    const growth = Number.isFinite(dt) && dt > 0 ? Math.ceil(this.capacity * Math.min(dt, RECOVERY_SECONDS) / RECOVERY_SECONDS) : 0;
    return Math.min(this.target, this.live + growth);
  }

  publish(count) {
    this.live = Math.min(this.target, count);
  }

  reset() {
    this.live = 0;
  }
}
