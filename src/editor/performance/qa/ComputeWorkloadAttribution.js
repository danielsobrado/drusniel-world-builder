/** Classify only names assigned by known compute owners. Mixed groups stay indivisible. */
export function computeWorkloadFamily(names) {
  const families = new Set(names.map(name => {
    if (/^snow-particles-(init|step)$/.test(name)) return 'snow-particles';
    if (/^snow-deform-(step|copy|tiled|sparse-step|sparse-copy)$/.test(name)) return 'snow-deformation';
    if (/^ocean-fft-(evolve(?:-.+)?|shared-evolution|(?:row|column)-(?:fused-)?\d+|(?:rows|columns)-workgroup)$/.test(name)) return 'ocean-fft';
    if (/ (?:reset indirect draw|frustum cull(?: workgroup)?)$/.test(name)) return 'vegetation-impostor';
    if (/^water-ripple-(forward|backward)$/.test(name)) return 'water-ripple';
    if (/^coastal-swash-(forward|backward)$/.test(name)) return 'coastal-swash';
    return 'unclassified';
  }));
  return families.size > 1 ? 'mixed' : families.values().next().value ?? 'unclassified';
}

/** A family total is unknown if even one of its observed groups lacks a timestamp. */
export function summarizeComputeWorkloads(groups) {
  const workloads = {};
  for (const { family, gpuMs, cpuMs } of groups) {
    const entry = workloads[family] ??= { groups: 0, measured: 0, gpuMs: 0, cpuMs: 0 };
    entry.groups++;
    if (Number.isFinite(gpuMs) && gpuMs >= 0) {
      entry.measured++;
      if (entry.gpuMs !== null) entry.gpuMs += gpuMs;
    } else entry.gpuMs = null;
    if (Number.isFinite(cpuMs) && cpuMs >= 0) {
      if (entry.cpuMs !== null) entry.cpuMs += cpuMs;
    } else entry.cpuMs = null;
  }
  return workloads;
}
