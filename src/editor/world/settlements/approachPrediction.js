/**
 * Lightweight ground-plane travel predictor for settlement and town streaming.
 *
 * Estimates smoothed horizontal velocity from successive focus poses and projects
 * a bounded look-ahead point so plans, kit assets, surface textures, and shaders
 * can begin preparing before the player crosses the residency boundary.
 */
export class ApproachPredictor {
  constructor({ lookaheadSeconds = 8, maxLookaheadMetres = 140, minSpeedMps = 1.5, smoothing = 0.25 } = {}) {
    this.lookaheadSeconds = lookaheadSeconds;
    this.maxLookaheadMetres = maxLookaheadMetres;
    this.minSpeedMps = minSpeedMps;
    this.smoothing = smoothing;
    this.lastFocus = null;
    this.lastTimeMs = null;
    this.vx = 0;
    this.vz = 0;
  }

  /**
   * Advance with the current canonical `(x, z)` focus and frame timestamp (ms).
   * Returns the predicted look-ahead `{ x, z }` (equal to `focus` when stationary).
   */
  update(focus, nowMs) {
    if (!focus || !Number.isFinite(focus.x) || !Number.isFinite(focus.z)) {
      return focus ?? { x: 0, z: 0 };
    }
    if (this.lastFocus && Number.isFinite(nowMs) && Number.isFinite(this.lastTimeMs)) {
      const dt = (nowMs - this.lastTimeMs) / 1000;
      if (dt > 0.001 && dt < 2) {
        const instVx = (focus.x - this.lastFocus.x) / dt;
        const instVz = (focus.z - this.lastFocus.z) / dt;
        const instSpeed = Math.hypot(instVx, instVz);
        // Ignore teleports (> 120 m/s) so a pose jump does not shoot lookahead across the map.
        if (instSpeed <= 120) {
          const alpha = this.smoothing;
          this.vx += (instVx - this.vx) * alpha;
          this.vz += (instVz - this.vz) * alpha;
        } else {
          this.vx = 0;
          this.vz = 0;
        }
      } else if (dt >= 2) {
        this.vx = 0;
        this.vz = 0;
      }
    }
    this.lastFocus = { x: focus.x, z: focus.z };
    this.lastTimeMs = nowMs;
    const speed = Math.hypot(this.vx, this.vz);
    if (speed < this.minSpeedMps) return { x: focus.x, z: focus.z };
    const lead = Math.min(this.maxLookaheadMetres, speed * this.lookaheadSeconds);
    const scale = lead / speed;
    return { x: focus.x + this.vx * scale, z: focus.z + this.vz * scale };
  }

  reset() {
    this.lastFocus = null;
    this.lastTimeMs = null;
    this.vx = 0;
    this.vz = 0;
  }
}
