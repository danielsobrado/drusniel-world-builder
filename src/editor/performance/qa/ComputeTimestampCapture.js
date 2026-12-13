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

/** Observes submitted compute groups using the renderer's existing timestamp owner. */
export class ComputeTimestampCapture {
  constructor(backend, isActive, now = () => performance.now()) {
    this.backend = backend;
    this.isActive = isActive;
    this.groups = new Map();
    this.untracked = new Map();
    this.expected = 0;
    this.originalBegin = backend.beginCompute;
    this.originalFinish = backend.finishCompute;
    this.begin = group => {
      const active = isActive();
      const started = active ? now() : null;
      if (active) this.expected++;
      const result = this.originalBegin.call(backend, group);
      if (active) {
        const uid = backend.getTimestampUID(group);
        if (typeof uid === 'string' && uid.startsWith('c:') && !this.groups.has(uid)) {
          const nodes = Array.isArray(group) ? group : [group];
          const names = nodes.map(node => node?.name?.trim() || 'unnamed');
          this.groups.set(uid, { name: names.join(' + '), family: computeWorkloadFamily(names), started, finished: false, cpuMs: null });
        }
      }
      return result;
    };
    this.finish = group => {
      const result = this.originalFinish.call(backend, group);
      if (isActive()) {
        const entry = this.groups.get(backend.getTimestampUID(group));
        if (entry && !entry.finished) {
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
    return ['beginCompute', 'finishCompute', 'getTimestampUID', 'hasTimestampQuery', 'getTimestamp']
      .every(name => typeof backend?.[name] === 'function');
  }

  reset() {
    this.expected = 0;
    this.groups.clear();
    this.untracked.clear();
  }

  snapshot() {
    return { expected: this.expected, groups: new Map(this.groups), untracked: Object.fromEntries(this.untracked) };
  }

  read({ expected, groups, untracked = {} }) {
    const passes = Object.create(null);
    const observations = [];
    let measured = 0;
    for (const [uid, entry] of groups) {
      const ms = entry.finished && this.backend.hasTimestampQuery(uid) ? this.backend.getTimestamp(uid) : null;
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
