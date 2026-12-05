const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/**
 * Runs are `{ hidden: family|null, totals: number[] }` (sampled GPU frame ms). A family's cost is
 * the median with everything drawn minus the median with it hidden, over all runs of each.
 */
export function familyCosts(runs) {
  const byHidden = new Map();
  for (const { hidden, totals } of runs) byHidden.set(hidden, [...(byHidden.get(hidden) ?? []), ...totals]);
  const all = median(byHidden.get(null) ?? []);
  const result = { allMs: all === null ? null : +all.toFixed(3), samples: byHidden.get(null)?.length ?? 0, families: {} };
  for (const [hidden, totals] of byHidden) {
    if (hidden === null) continue;
    const without = median(totals);
    result.families[hidden] = { costMs: all === null || without === null ? null : +(all - without).toFixed(3), samples: totals.length };
  }
  return result;
}
