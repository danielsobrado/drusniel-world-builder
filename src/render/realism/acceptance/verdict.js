// P12 verdict arithmetic (11-acceptance, "Verdict and recovery"): nearest-rank
// percentiles, the paired A1 B1 B2 A2 classification, the desktop gates and the ordered
// bisection of feature groups. Two pairs never imply statistical significance.

/** Nearest rank: x[ceil(q·n) - 1] of the sorted samples. */
export function nearestRank(samples, q) {
  if (!samples.length) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)];
}

/**
 * Lower-is-better paired comparison.
 * @returns {{ d1: number, d2: number, delta: number, spread: number, verdict: 'regression'|'improvement'|'neutral'|'inconclusive' }}
 */
export function pairedVerdict({ A1, A2, B1, B2 }, allowance) {
  const d1 = B1 - A1;
  const d2 = B2 - A2;
  const spread = Math.abs(A1 - A2);
  const limit = Math.max(spread, allowance);
  let verdict = 'neutral';
  if (d1 > limit && d2 > limit) verdict = 'regression';
  else if (d1 < -limit && d2 < -limit) verdict = 'improvement';
  else if ((d1 > limit) !== (d2 > limit) || (d1 < -limit) !== (d2 < -limit)) verdict = 'inconclusive';
  return { d1, d2, delta: (d1 + d2) / 2, spread, verdict };
}

/**
 * Desktop proposal gates for one route. Absolute failures stand regardless of spread;
 * missing evidence or a control failure is never a pass.
 */
export function desktopGates(route, { cpuAllowanceMs = 0.25, gpuHeadroomMs }) {
  const failures = [];
  if (!route.evidenceComplete) failures.push('missing evidence');
  if (route.controlFailure) failures.push('pre-existing control failure');
  if (!(route.candidateFrameP95 <= 1000 / 60)) failures.push('frame p95 above 16.667 ms');
  if (route.newSyncCompiles > 0) failures.push('synchronous gameplay compile');
  if (route.reproducibleSpikes > 0) failures.push('reproducible >33.3 ms spike');
  if (route.newReadinessFailures > 0) failures.push('collision or readiness failure');
  const cpu = pairedVerdict(route.cpuP95, cpuAllowanceMs);
  if (cpu.verdict === 'regression') failures.push('CPU p95 regression');
  if (cpu.verdict === 'inconclusive') failures.push('CPU p95 inconclusive');
  const gpu = pairedVerdict(route.gpuP95, gpuHeadroomMs);
  if (gpu.verdict === 'regression') failures.push('GPU p95 above headroom');
  if (gpu.verdict === 'inconclusive') failures.push('GPU p95 inconclusive');
  if (route.memoryOverLimit) failures.push('memory over profile limit');
  if (route.leakTrend) failures.push('retained-byte trend after ten cycles');
  const status = failures.length === 0 ? 'NATIVE_PASS'
    : failures.every(f => f.endsWith('inconclusive')) ? 'INCONCLUSIVE'
      : failures.includes('missing evidence') ? 'BLOCKED' : 'FAIL';
  return { status, failures, cpu, gpu };
}

export const FEATURE_GROUPS = Object.freeze(['P1-2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10', 'P11']);

/**
 * Next bisection step for an unknown cause.
 * @param {string[]} groups the groups still suspected, in order
 * @param {(enabled: string[]) => boolean} reproduces runs the frozen scene with only `enabled` on
 * @returns {string[]} the smallest failing set found
 */
export function bisectGroups(groups, reproduces) {
  if (groups.length <= 1) return groups;
  const half = Math.ceil(groups.length / 2);
  const lower = groups.slice(0, half);
  const upper = groups.slice(half);
  const lowerFails = reproduces(lower);
  const upperFails = reproduces(upper);
  if (lowerFails && upperFails) return [...bisectGroups(lower, reproduces), ...bisectGroups(upper, reproduces)];
  if (lowerFails) return bisectGroups(lower, reproduces);
  if (upperFails) return bisectGroups(upper, reproduces);
  // An interaction: add the upper groups back to the lower half in ascending order.
  for (let i = 1; i <= upper.length; i += 1) {
    if (reproduces([...lower, ...upper.slice(0, i)])) return [...bisectGroups(lower, g => reproduces([...g, upper[i - 1]])), upper[i - 1]];
  }
  return groups;
}
