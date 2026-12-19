import { PerfCounters } from '../editor/performance/qa/PerfCounters.js';

export const TERRAIN_SUBMISSION_COUNTERS = Object.freeze([
  'terrainColdSubmissions', 'terrainColdSubmissionCpuMs', 'terrainColdSubmissionMaxCpuMs',
  'terrainWarmSubmissions', 'terrainWarmSubmissionCpuMs',
]);

const TERRAIN_NAME = /^terrain-slot[-_:.]\d+$/;

/**
 * CPU time of terrain draw submissions (pipeline lookup, bindings and draw), split into
 * cold ones — the first submission of a slot with a geometry it has not drawn before, in
 * any pass — and warm repeats. Perf QA only; not GPU time.
 */
export class TerrainSubmissionTiming {
  constructor(clock = () => performance.now(), counters = PerfCounters) {
    this.clock = clock;
    this.counters = counters;
    this.drawn = new WeakMap();
  }

  measure(object, run) {
    if (!TERRAIN_NAME.test(object?.name ?? '')) return run();
    const geometry = object.geometry ?? null;
    const cold = this.drawn.get(object) !== geometry;
    const start = this.clock();
    try { return run(); }
    finally {
      const elapsed = Math.max(0, this.clock() - start);
      if (cold) {
        this.drawn.set(object, geometry);
        this.counters.inc('terrainColdSubmissions');
        this.counters.inc('terrainColdSubmissionCpuMs', elapsed);
        this.counters.set('terrainColdSubmissionMaxCpuMs',
          Math.max(this.counters.get('terrainColdSubmissionMaxCpuMs'), elapsed));
      } else {
        this.counters.inc('terrainWarmSubmissions');
        this.counters.inc('terrainWarmSubmissionCpuMs', elapsed);
      }
    }
  }
}
