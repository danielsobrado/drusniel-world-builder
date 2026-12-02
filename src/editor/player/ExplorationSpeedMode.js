const SHIFT_CODES = new Set(['ShiftLeft', 'ShiftRight']);

/** Double-tap travel mode; derived physics settings never mutate authoring config. */
export class ExplorationSpeedMode {
  constructor(config, settings = {}, now = () => performance.now()) {
    this.enabled = settings.enabled ?? true;
    this.multiplier = settings.speedMultiplier ?? 3;
    this.windowMs = settings.doubleTapWindowMs ?? 300;
    this.now = now;
    this.authoredConfig = config;
    this.pinSpeeds(null);
    this.active = false;
    this.resetGesture();
  }

  get config() { return this.active ? this.fastConfig : this.normalConfig; }

  /** QA routes run at fixed speeds (`{ walkSpeed, runMultiplier }`); null restores the authored ones. */
  pinSpeeds(speeds) {
    this.normalConfig = speeds ? { ...this.authoredConfig, ...speeds } : this.authoredConfig;
    this.fastConfig = { ...this.normalConfig, walkSpeed: this.normalConfig.walkSpeed * this.multiplier };
  }

  setActive(active) {
    this.active = this.enabled && Boolean(active);
    this.resetGesture();
  }

  resetGesture() { this.lastTap = Number.NEGATIVE_INFINITY; }

  handleKeyDown(event) {
    if (!this.enabled || event.repeat || !SHIFT_CODES.has(event.code)) return false;
    const now = this.now();
    if (now - this.lastTap >= 0 && now - this.lastTap <= this.windowMs) {
      this.setActive(!this.active);
      return true;
    }
    this.lastTap = now;
    return false;
  }
}
