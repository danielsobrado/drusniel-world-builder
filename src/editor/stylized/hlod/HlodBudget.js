export class HlodBudget {
  constructor(options) {
    this.options = options;
    this.scale = 1;
    this.previous = null;
  }

  update(timestamp) {
    if (!this.options?.adaptive) return 1;
    const dt = timestamp - (this.previous ?? timestamp);
    this.previous = timestamp;
    const { frameTargetMs, responseFrames, maxErrorScale } = this.options;
    if (dt > 0 && dt < frameTargetMs * responseFrames) {
      const target = Math.min(maxErrorScale, Math.max(1, dt / frameTargetMs));
      this.scale += (target - this.scale) / responseFrames;
    }
    return this.scale;
  }
}
