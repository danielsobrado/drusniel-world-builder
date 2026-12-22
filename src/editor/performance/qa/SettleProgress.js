/** Ages, retries and cancellations change while nothing gets done, so they never count as progress. */
const NOT_PROGRESS = /(?:Age|Ages|Ms|At)$|^(?:blocked|blockedJobs|cancelled|supersededJobs|focus)$/;

/** What a settling scene has done and has left, as one comparable string. */
export function settleProgressDigest({ terrain = {}, scenery = {}, collision, construction, reflections }, prepared = 0) {
  const { resident, loading, pendingCommits } = terrain;
  return JSON.stringify([resident, loading, pendingCommits, collision, construction, reflections?.ready, prepared, scenery],
    (key, value) => (NOT_PROGRESS.test(key) ? undefined : value));
}

/** The gates a scene still waits on; scenery is broken down to the subsystem. */
export function settleBlockers({ terrain, scenery, collision, construction, reflections }) {
  return [
    ...(terrain?.loading > 0 || terrain?.pendingCommits > 0 ? ['terrain'] : []),
    ...(scenery?.ready === false ? (scenery.blockers?.length ? scenery.blockers.map(name => `scenery:${name}`) : ['scenery']) : []),
    ...(collision === false ? ['collision'] : []),
    ...(construction === false ? ['construction'] : []),
    ...(reflections?.ready === false ? ['reflections'] : []),
  ];
}

/**
 * Tells a slow settle from a stuck one: stalled once nothing at all has changed for `stallMs`
 * (player entry's 60 s). A stuck pose otherwise waited out its whole timeout, 300 s in the look runs.
 */
export class SettleProgress {
  constructor({ stallMs = 60000, sampleMs = 1000 } = {}) {
    this.stallMs = stallMs;
    this.sampleMs = sampleMs;
    this.digest = null;
    this.progressAt = 0;
    this.sampledAt = -Infinity;
  }

  /** @returns {boolean} whether the settle is stuck; samples at most once per `sampleMs` */
  update(now, readDigest) {
    if (now - this.sampledAt < this.sampleMs) return false;
    this.sampledAt = now;
    const digest = readDigest();
    if (digest !== this.digest) {
      this.digest = digest;
      this.progressAt = now;
    }
    return now - this.progressAt >= this.stallMs;
  }
}
