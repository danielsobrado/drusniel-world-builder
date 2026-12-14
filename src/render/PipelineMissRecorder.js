import { PIPELINE_MISS_CPU_PREFIX, PIPELINE_MISS_PREFIX } from '../editor/performance/qa/renderSpikeReport.js';

const MAX_MISS_KEYS = 64;

/** Attribute synchronous backend-call time to the same bounded keys as miss counts. */
export function createPipelineMissRecorder({ counters, clock, maxKeys = MAX_MISS_KEYS }) {
  const keys = new Set();
  return {
    measure(pass, family, reason, operation, receiver, args) {
      let key = `${pass}:${family}:${reason}`;
      if (keys.size < maxKeys || keys.has(key)) keys.add(key);
      else key = 'overflow';
      counters.inc(PIPELINE_MISS_PREFIX + key);
      const start = clock();
      try {
        return operation.apply(receiver, args);
      } finally {
        const elapsed = clock() - start;
        if (Number.isFinite(elapsed) && elapsed >= 0) counters.inc(PIPELINE_MISS_CPU_PREFIX + key, elapsed);
      }
    },
  };
}
