/** Cadence only: never changes texture topology, wave phase or geometry resources. */
export class OceanFftAdaptiveCadence {
  constructor(settings) {
    this.settings = settings;
    this.reset();
  }

  reset() {
    this.lastMs = null;
    this.pressureSince = null;
    this.recoverySince = null;
    this.reduced = false;
  }

  observe(nowMs, altitudeMeters, protectedView = false) {
    const s = this.settings;
    if (!s.enabled || protectedView || !Number.isFinite(nowMs) || !Number.isFinite(altitudeMeters)
        || altitudeMeters <= s.exitHeightMeters) {
      this.reset();
      return false;
    }
    const dt = this.lastMs === null ? 0 : nowMs - this.lastMs;
    if (dt <= 0 || dt > s.maxSampleGapMs) {
      this.reset();
      this.lastMs = nowMs;
      return false;
    }
    this.lastMs = nowMs;
    if (!this.reduced) {
      if (altitudeMeters >= s.enterHeightMeters && dt >= s.enterFrameMs) {
        this.pressureSince ??= nowMs - dt;
        if (nowMs - this.pressureSince >= s.pressureHoldMs) {
          this.reduced = true;
          this.pressureSince = null;
        }
      } else this.pressureSince = null;
    } else {
      if (dt <= s.exitFrameMs) {
        this.recoverySince ??= nowMs - dt;
        if (nowMs - this.recoverySince >= s.recoveryHoldMs) {
          this.reduced = false;
          this.recoverySince = null;
        }
      } else this.recoverySince = null;
    }
    return this.reduced;
  }

  shouldDefer({ nowMs, timeSeconds, lastMs, lastTimeSeconds, mandatory = false, maxWaterGapSeconds = Infinity }) {
    if (!this.reduced || mandatory || ![nowMs, timeSeconds, lastMs, lastTimeSeconds].every(Number.isFinite)) return false;
    const interval = Math.min(1 / this.settings.reducedUpdateHz, maxWaterGapSeconds);
    const wallAge = (nowMs - lastMs) / 1000;
    const waterAge = timeSeconds - lastTimeSeconds;
    return wallAge >= 0 && waterAge >= 0 && wallAge < interval - 1e-9 && waterAge < interval - 1e-9;
  }
}
