const MEDIAN_FIELDS = {
  p95Ms: phase => phase.result.frame.p95Ms,
  p99Ms: phase => phase.result.frame.p99Ms,
  gpuP95Ms: phase => phase.result.gpuFrameMs,
  rendererBytes: phase => phase.result.after.state.rendererBytes,
  elapsedMs: phase => phase.result.elapsedMs,
  missingTerrainFraction: phase => phase.kind === 'flight'
    ? phase.result.outcome.missingTerrainFrames / phase.result.outcome.renderedSteps : null,
};

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
  return value;
}

function identity(value) { return JSON.stringify(stable(value)); }

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function groupReport(report, minimumRuns) {
  if (report.schemaVersion !== 2 || !report.complete || report.visualOnly || !report.runs?.length) {
    throw new Error('Complete non-video schema-v2 hardware report required.');
  }
  const config = { ...report.config };
  delete config.runs;
  const groups = new Map();
  const ids = new Map();
  let environment;
  for (const run of report.runs) {
    if (typeof run.partition !== 'boolean' || run.failure || run.checkFailures?.length || !run.environment || run.environment.headless !== false || run.environment.backend !== 'webgpu'
        || run.environment.adapter?.fallback !== false) throw new Error('Report contains unsuccessful hardware runs.');
    const env = { ...run.environment };
    delete env.partition;
    const current = identity(env);
    if (environment && environment !== current) throw new Error('Hardware or environment changed inside report.');
    environment = current;
    if (!ids.has(run.partition)) ids.set(run.partition, new Set());
    const runIds = ids.get(run.partition);
    if (runIds.has(run.run)) throw new Error('Duplicate run identity.');
    runIds.add(run.run);
    if (!run.phases?.length) throw new Error('No measured phases.');
    const seen = new Set();
    for (const phase of run.phases) {
      if (seen.has(phase.id) || phase.result.failure) throw new Error('Invalid or duplicate phase.');
      seen.add(phase.id);
      const key = JSON.stringify([run.partition, phase.id, phase.kind]);
      const group = groups.get(key) ?? { partition: run.partition, id: phase.id, kind: phase.kind, phases: [] };
      group.phases.push(phase);
      groups.set(key, group);
    }
  }
  if (ids.size !== 2) throw new Error('Both partition variants are required.');
  for (const [variant, runIds] of ids) {
    if (runIds.size < minimumRuns) throw new Error('Insufficient independent runs for partition=' + variant);
  }
  for (const group of groups.values()) {
    if (group.phases.length !== ids.get(group.partition).size) throw new Error('Incomplete matched phase coverage: ' + group.id);
  }
  return { config: identity(config), environment, groups };
}

export function compareHardwareBaseline(baseline, candidate, policy) {
  if (!Number.isSafeInteger(policy.minimumRuns) || policy.minimumRuns < 2) throw new Error('At least two runs required.');
  const metrics = Object.entries(policy.metrics ?? {});
  if (!metrics.length) throw new Error('No regression thresholds configured.');
  for (const [name, rule] of metrics) {
    if (!MEDIAN_FIELDS[name] || !Number.isFinite(rule.relative) || rule.relative < 0
        || !Number.isFinite(rule.absolute) || rule.absolute < 0
        || !Array.isArray(rule.kinds) || !rule.kinds.length) throw new Error('Invalid threshold: ' + name);
  }
  const before = groupReport(baseline, policy.minimumRuns), after = groupReport(candidate, policy.minimumRuns);
  if (before.config !== after.config || before.environment !== after.environment) {
    throw new Error('Baseline and candidate hardware, browser or route configuration differ.');
  }
  if (before.groups.size !== after.groups.size) throw new Error('Phase coverage differs.');
  const checks = [];
  for (const [key, group] of before.groups) {
    const match = after.groups.get(key);
    if (!match) throw new Error('Missing candidate phase: ' + group.id);
    for (const [metric, rule] of metrics) {
      if (!rule.kinds.includes(group.kind)) continue;
      const a = group.phases.map(MEDIAN_FIELDS[metric]), b = match.phases.map(MEDIAN_FIELDS[metric]);
      const valid = values => values.filter(value => Number.isFinite(value) && value >= 0);
      const av = valid(a), bv = valid(b);
      const row = { partition: group.partition, id: group.id, metric, baselineSamples: av.length, candidateSamples: bv.length };
      if (av.length !== a.length || bv.length !== b.length) {
        checks.push({ ...row, status: 'unverified' });
        continue;
      }
      const reference = median(av), measured = median(bv);
      const limit = reference + Math.max(rule.absolute, reference * rule.relative);
      checks.push({ ...row, reference, measured, limit, status: measured <= limit ? 'pass' : 'fail' });
    }
  }
  if (!checks.length) throw new Error('Policy did not match any measured phases.');
  return { checks, passed: checks.every(check => check.status === 'pass'),
    failed: checks.filter(check => check.status === 'fail').length,
    unverified: checks.filter(check => check.status === 'unverified').length };
}
