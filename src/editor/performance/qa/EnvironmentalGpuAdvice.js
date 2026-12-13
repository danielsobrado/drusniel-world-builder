const REVIEWABLE = new Set(['snow-particles', 'ocean-fft']);
const positive = value => Number.isFinite(value) && value > 0;

/** Offline evidence policy only. Never binds to a renderer or changes quality. */
export class EnvironmentalGpuAdvice {
  constructor(settings) {
    const { scope, maxAgeMs, minimumDwellMs, pressureSamples, recoverySamples, workloadBudgets } = settings;
    if (typeof scope !== 'string' || !scope || !positive(maxAgeMs)
        || !Number.isFinite(minimumDwellMs) || minimumDwellMs < 0
        || !Number.isSafeInteger(pressureSamples) || pressureSamples < 2
        || !Number.isSafeInteger(recoverySamples) || recoverySamples < 2
        || !workloadBudgets || typeof workloadBudgets !== 'object' || Array.isArray(workloadBudgets)) {
      throw new RangeError('Invalid environmental GPU advice settings.');
    }
    for (const [family, limits] of Object.entries(workloadBudgets)) {
      if (!REVIEWABLE.has(family) || !positive(limits?.highMs) || !positive(limits?.lowMs)
          || limits.lowMs >= limits.highMs) throw new RangeError(`Invalid advice budget: ${family}`);
    }
    this.settings = { ...settings, workloadBudgets: structuredClone(workloadBudgets) };
    this.last = null;
    this.recommendation = null;
    this.changed = -Infinity;
    this.streaks = new Map();
  }

  result(reason, transition = null) {
    return { recommendation: this.recommendation, reason, transition };
  }

  clear(reason) {
    const previous = this.recommendation;
    this.recommendation = null;
    this.streaks.clear();
    this.changed = -Infinity;
    return this.result(reason, previous ? { from: previous, to: null } : null);
  }

  observe(sample, { now, eligible = [] } = {}) {
    const { scope, maxAgeMs, minimumDwellMs, pressureSamples, recoverySamples, workloadBudgets } = this.settings;
    const age = now - sample?.timestamp;
    if (!sample || sample.scope !== scope || !Number.isFinite(now) || !Number.isFinite(sample.timestamp)
        || !Array.isArray(eligible) || !Number.isFinite(age) || age < 0 || age > maxAgeMs
        || !Number.isSafeInteger(sample.generation) || sample.generation < 0
        || !Number.isSafeInteger(sample.frame) || sample.frame < 0) return this.clear('invalid-context');
    const previous = this.last;
    if (previous && sample.generation < previous.generation) return this.clear('old-generation');
    const newGeneration = previous && sample.generation > previous.generation;
    let reset = newGeneration ? this.clear('new-generation') : null;
    if (previous && !newGeneration && (sample.frame < previous.frame || sample.timestamp < previous.timestamp
        || (sample.frame === previous.frame) !== (sample.timestamp === previous.timestamp))) {
      return this.clear('out-of-order');
    }
    const duplicate = previous && !newGeneration && sample.frame === previous.frame;
    this.last = { generation: sample.generation, frame: sample.frame, timestamp: sample.timestamp };
    if (previous && !newGeneration && sample.timestamp - previous.timestamp > maxAgeMs) reset = this.clear('sample-gap');
    if (sample.complete !== true || !Number.isSafeInteger(sample.expected) || sample.expected < 1
        || sample.measured !== sample.expected || !Number.isFinite(sample.totalMs) || sample.totalMs < 0
        || !sample.workloads || !sample.untracked || Object.keys(sample.untracked).length
        || Object.hasOwn(sample.workloads, 'mixed') || Object.hasOwn(sample.workloads, 'unclassified')) {
      return this.clear('incomplete-coverage');
    }
    const allowed = new Set(eligible.filter(family => Object.hasOwn(workloadBudgets, family)));
    const cost = family => {
      const row = sample.workloads[family];
      return row && Number.isSafeInteger(row.groups) && row.groups > 0 && row.measured === row.groups
        && Number.isFinite(row.gpuMs) && row.gpuMs >= 0 ? row.gpuMs : null;
    };
    if (this.recommendation && (!allowed.has(this.recommendation) || cost(this.recommendation) === null)) {
      return this.clear('protected-or-unmeasured');
    }
    for (const family of this.streaks.keys()) if (!allowed.has(family)) this.streaks.delete(family);
    if (duplicate) return this.result('duplicate');
    const candidates = [];
    for (const family of allowed) {
      const ms = cost(family), limits = workloadBudgets[family];
      const streak = this.streaks.get(family) ?? { high: 0, low: 0 };
      streak.high = ms !== null && ms > limits.highMs ? streak.high + 1 : 0;
      streak.low = ms !== null && ms < limits.lowMs ? streak.low + 1 : 0;
      this.streaks.set(family, streak);
      if (streak.high >= pressureSamples) candidates.push({ family, ratio: ms / limits.highMs });
    }
    if (sample.timestamp - this.changed < minimumDwellMs) return this.result('dwell');
    if (this.recommendation) {
      if (this.streaks.get(this.recommendation)?.low >= recoverySamples) {
        const from = this.recommendation;
        this.recommendation = null;
        this.changed = sample.timestamp;
        this.streaks.clear();
        return this.result('recovery', { from, to: null });
      }
      return this.result('holding');
    }
    candidates.sort((a, b) => b.ratio - a.ratio || a.family.localeCompare(b.family));
    if (!candidates.length) return reset ?? this.result('observing');
    this.recommendation = candidates[0].family;
    this.changed = sample.timestamp;
    this.streaks.clear();
    return this.result('sustained-workload-cost', { from: null, to: this.recommendation });
  }
}
