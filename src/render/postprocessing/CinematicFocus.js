// Smooth optical power, so a brief hit on the horizon cannot pull a near subject out of focus.
export class CinematicFocus {
  reset() {
    this.camera = null;
  }

  update(camera, now, settings, current, resolve) {
    const p = camera.position, q = camera.quaternion;
    const cut = this.camera !== camera || this.mode !== settings.focusMode || now < this.time
      || now - this.time > settings.cutGapMs || Math.hypot(p.x - this.x, p.y - this.y, p.z - this.z) > settings.cutMeters
      || Math.abs(q.x * this.qx + q.y * this.qy + q.z * this.qz + q.w * this.qw)
        < Math.cos(settings.cutDegrees * Math.PI / 360);
    const dt = cut ? 0 : (now - this.time) / 1000;
    this.camera = camera;
    this.mode = settings.focusMode;
    this.time = now;
    this.x = p.x; this.y = p.y; this.z = p.z;
    this.qx = q.x; this.qy = q.y; this.qz = q.z; this.qw = q.w;
    if (cut) {
      this.target = null;
      this.next = now;
    }
    if (now >= this.next) {
      this.next = now + 1000 / settings.focusHz;
      const hit = resolve();
      if (Number.isFinite(hit) && hit > 0) {
        if (this.target === null) {
          this.previous = this.last = this.target = hit;
          return hit;
        }
        const median = Math.max(Math.min(this.previous, this.last), Math.min(hit, Math.max(this.previous, this.last)));
        this.previous = this.last;
        this.last = hit;
        if (Math.abs(median - this.target) > this.target * settings.focusDeadband) this.target = median;
      }
    }
    if (this.target === null) return cut ? settings.manualFocusMeters : current;
    if (!(current > 0) || !settings.focusSmoothing) return this.target;
    const alpha = -Math.expm1(-settings.focusSmoothing * dt);
    return 1 / ((1 - alpha) / current + alpha / this.target);
  }
}
