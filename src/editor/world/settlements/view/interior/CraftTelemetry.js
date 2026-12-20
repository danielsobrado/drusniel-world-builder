import { PerfCounters } from '../../../../performance/qa/PerfCounters.js';

/** Last successful reply from each worker. Counts reset when that worker is replaced. */
export function recordCraftStats(prefix, stats) {
  if (!stats) return;
  for (const [key, value] of Object.entries(stats)) {
    PerfCounters.set(prefix + 'Craft' + key[0].toUpperCase() + key.slice(1), value);
  }
}
