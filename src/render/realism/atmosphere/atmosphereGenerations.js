// P5 generation control (06-atmosphere, last paragraphs of "Tables"): quantized keys,
// coalesced requests, at most one replacement started per .5 s of simulation, stale
// completions rejected, and an S-shaped crossfade between complete sets. Yaw and
// rebase never change the key.

export function atmosphereKey(params, { aerosol, sunElevationDeg, observerAltitudeM }) {
  const q = params.quantize;
  const nearest = (v, step) => Math.round(v / step) * step;
  return Object.freeze({
    aerosol: nearest(aerosol, q.aerosolStep),
    elevationDeg: nearest(sunElevationDeg, q.elevationDegrees),
    altitudeM: nearest(observerAltitudeM, q.altitudeM),
  });
}

export function keyString(key) {
  return `${key.aerosol}|${key.elevationDeg}|${key.altitudeM}`;
}

export class AtmosphereGenerations {
  constructor(params) {
    this.params = params;
    this.generation = 0;
    this.pending = null;
    this.inFlight = null;
    this.lastStartMs = -Infinity;
    this.current = null;
    this.previous = null;
    this.fadeStartMs = 0;
  }

  /** Record the wanted key; returns a started job or null (coalesced or rate-limited). */
  request(key, nowMs) {
    const wanted = keyString(key);
    const active = this.inFlight?.id ?? this.current?.id;
    if (wanted === active) {
      this.pending = null;
      return null;
    }
    this.pending = { key, id: wanted };
    return this.tick(nowMs);
  }

  /** Start the coalesced pending job when the rate limit allows. */
  tick(nowMs) {
    if (!this.pending || nowMs - this.lastStartMs < this.params.rebuildMs) return null;
    this.generation += 1;
    this.inFlight = { ...this.pending, generation: this.generation };
    this.pending = null;
    this.lastStartMs = nowMs;
    return this.inFlight;
  }

  /** Accept a finished set only from the newest generation. */
  complete(job, tables, nowMs) {
    if (!this.inFlight || job.generation !== this.inFlight.generation) return false;
    this.previous = this.current;
    this.current = { id: job.id, key: job.key, tables, generation: job.generation };
    this.inFlight = null;
    this.fadeStartMs = nowMs;
    return true;
  }

  /** Weight of the current set against the previous one, S over crossfadeMs. */
  crossfade(nowMs) {
    if (!this.previous) return 1;
    const t = Math.min(1, Math.max(0, (nowMs - this.fadeStartMs) / this.params.crossfadeMs));
    return t * t * (3 - 2 * t);
  }
}
