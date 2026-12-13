/** Observes submitted compute groups using the renderer's existing timestamp owner. */
export class ComputeTimestampCapture {
  constructor(backend, isActive) {
    this.backend = backend;
    this.isActive = isActive;
    this.groups = new Map();
    this.expected = 0;
    this.originalBegin = backend.beginCompute;
    this.originalFinish = backend.finishCompute;
    this.begin = group => {
      const result = this.originalBegin.call(backend, group);
      if (isActive()) {
        this.expected++;
        const uid = backend.getTimestampUID(group);
        if (typeof uid === 'string' && uid.startsWith('c:') && !this.groups.has(uid)) {
          const nodes = Array.isArray(group) ? group : [group];
          const names = nodes.map(node => node?.name?.trim() || 'unnamed');
          this.groups.set(uid, { name: names.join(' + '), finished: false });
        }
      }
      return result;
    };
    this.finish = group => {
      const result = this.originalFinish.call(backend, group);
      if (isActive()) {
        const entry = this.groups.get(backend.getTimestampUID(group));
        if (entry) entry.finished = true;
      }
      return result;
    };
    backend.beginCompute = this.begin;
    backend.finishCompute = this.finish;
  }

  static supported(backend) {
    return ['beginCompute', 'finishCompute', 'getTimestampUID', 'hasTimestampQuery', 'getTimestamp']
      .every(name => typeof backend?.[name] === 'function');
  }

  reset() {
    this.expected = 0;
    this.groups.clear();
  }

  snapshot() {
    return { expected: this.expected, groups: new Map(this.groups) };
  }

  read({ expected, groups }) {
    const passes = Object.create(null);
    let measured = 0;
    for (const [uid, entry] of groups) {
      if (!entry.finished || !this.backend.hasTimestampQuery(uid)) continue;
      const ms = this.backend.getTimestamp(uid);
      if (!Number.isFinite(ms) || ms < 0) continue;
      passes[entry.name] = (passes[entry.name] ?? 0) + ms;
      measured++;
    }
    const complete = expected > 0 && measured === expected;
    return { expected, measured, complete, passes: { ...passes },
      totalMs: complete ? Object.values(passes).reduce((sum, ms) => sum + ms, 0) : null };
  }

  dispose() {
    if (this.backend.beginCompute === this.begin) this.backend.beginCompute = this.originalBegin;
    if (this.backend.finishCompute === this.finish) this.backend.finishCompute = this.originalFinish;
    this.reset();
  }
}
