import { computeWorkloadFamily, summarizeComputeWorkloads } from './ComputeWorkloadAttribution.js';

const captures = new WeakMap();

/** Record known direct compute submissions without inventing GPU durations. */
export function recordUntrackedCompute(backend, name, passes) {
  const capture = captures.get(backend);
  if (!capture?.isActive()) return;
  const entry = capture.untracked.get(name) ?? { submissions: 0, passes: 0 };
  entry.submissions++;
  entry.passes += passes;
  capture.untracked.set(name, entry);
}

/** Observes submitted compute groups with a GPU timer round each. */
export class ComputeTimestampCapture {
  constructor(backend, isActive, now = () => performance.now()) {
    this.backend = backend;
    this.isActive = isActive;
    this.groups = [];
    this.open = new Map();
    this.untracked = new Map();
    this.expected = 0;
    this.originalBegin = backend.beginCompute;
    this.originalFinish = backend.finishCompute;
    this.begin = group => {
      if (!isActive()) return this.originalBegin.call(backend, group);
      const started = now();
      this.expected++;
      const timer = backend.beginTimer();
      try { return this.originalBegin.call(backend, group); }
      finally {
        const names = (Array.isArray(group) ? group : [group]).map(node => node?.name?.trim() || 'unnamed');
        const entry = { name: names.join(' + '), family: computeWorkloadFamily(names), started, finished: false, cpuMs: null,
          time: backend.endTimer(timer) };
        // A frame that is never read must not leave a rejection unhandled.
        entry.time.catch(() => {});
        this.groups.push(entry);
        this.open.set(group, entry);
      }
    };
    this.finish = group => {
      const result = this.originalFinish.call(backend, group);
      if (isActive()) {
        const entry = this.open.get(group);
        if (entry) {
          this.open.delete(group);
          entry.finished = true;
          entry.cpuMs = Math.max(0, now() - entry.started);
        }
      }
      return result;
    };
    backend.beginCompute = this.begin;
    backend.finishCompute = this.finish;
    captures.set(backend, this);
  }

  static supported(backend) {
    return ['beginCompute', 'finishCompute', 'beginTimer', 'endTimer']
      .every(name => typeof backend?.[name] === 'function');
  }

  reset() {
    this.expected = 0;
    this.groups = [];
    this.open.clear();
    this.untracked.clear();
  }

  snapshot() {
    return { expected: this.expected, groups: [...this.groups], untracked: Object.fromEntries(this.untracked) };
  }

  async read({ expected, groups, untracked = {} }) {
    const passes = Object.create(null);
    const observations = [];
    let measured = 0;
    for (const entry of groups) {
      const ms = entry.finished ? (await entry.time)?.delta : null;
      const valid = Number.isFinite(ms) && ms >= 0;
      observations.push({ family: entry.family, gpuMs: valid ? ms : null, cpuMs: entry.cpuMs });
      if (!valid) continue;
      passes[entry.name] = (passes[entry.name] ?? 0) + ms;
      measured++;
    }
    const complete = expected > 0 && measured === expected;
    return { expected, measured, complete, passes: { ...passes },
      workloads: summarizeComputeWorkloads(observations), untracked,
      totalMs: complete ? Object.values(passes).reduce((sum, ms) => sum + ms, 0) : null };
  }

  dispose() {
    if (this.backend.beginCompute === this.begin) this.backend.beginCompute = this.originalBegin;
    if (this.backend.finishCompute === this.finish) this.backend.finishCompute = this.originalFinish;
    if (captures.get(this.backend) === this) captures.delete(this.backend);
    this.reset();
  }
}
