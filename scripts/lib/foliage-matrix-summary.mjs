const METRICS = Object.freeze([
  'luminanceP10', 'luminanceP50', 'luminanceP90', 'meanSrgbSaturation',
  'topMinusBottomLuminance', 'highlightClipFraction', 'shadowClipFraction',
]);
const RELATIVE_METRICS = METRICS.slice(0, 4);
const NOISE_FLOOR = 0.001;
const RELATIVE_FLOOR = 0.0001;

export function foliageSummaryRows(run, analysis) {
  const rows = [];
  if (!Array.isArray(analysis?.regions) || !analysis.regions.length) throw new Error('Missing regions: ' + run);
  for (const region of analysis.regions) {
    for (const shot of region.shots) {
      if (shot.id.startsWith('baseline-repeat-') || shot.id === 'restored') continue;
      const baseline = {}, delta = {}, noise = {}, active = {};
      for (const key of METRICS) {
        baseline[key] = region.baseline[key];
        delta[key] = shot.delta[key];
        noise[key] = region.aaMaxAbsoluteDelta[key];
        active[key] = shot.metrics[key];
        if (![baseline[key], delta[key], noise[key], active[key]].every(Number.isFinite) ||
            noise[key] < 0 || Math.abs(active[key] - baseline[key] - delta[key]) > 1e-10) {
          throw new Error('Invalid region metric: ' + run + '/' + region.id + '/' + shot.id + '/' + key);
        }
      }
      rows.push({ run, region: region.id, variant: shot.id, baseline, delta, noise, active });
    }
  }
  return rows;
}

const mean = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;

export function aggregateFoliageRows(rows) {
  const groups = new Map();
  for (const row of rows) {
    const group = groups.get(row.variant) ?? [];
    group.push(row);
    groups.set(row.variant, group);
  }
  return [...groups].map(([variant, group]) => {
    const relative = Object.fromEntries(RELATIVE_METRICS.map(key => {
      const eligible = group.filter(row => row.baseline[key] >= RELATIVE_FLOOR);
      return [key, { mean: mean(eligible.map(row => row.delta[key] / row.baseline[key])), count: eligible.length }];
    }));
    const ratio = side => {
      const eligible = group.filter(row => row[side].luminanceP10 >= RELATIVE_FLOOR);
      return { mean: mean(eligible.map(row => row[side].luminanceP90 / row[side].luminanceP10)), count: eligible.length };
    };
    return {
      variant, regionCount: group.length, relative,
      movedRegions: group.filter(row => RELATIVE_METRICS.some(key =>
        Math.abs(row.delta[key]) > 2 * Math.max(row.noise[key], NOISE_FLOOR))).length,
      baselineContrast: ratio('baseline'), activeContrast: ratio('active'),
      highlightClip: { absolute: mean(group.map(row => row.active.highlightClipFraction)),
        delta: mean(group.map(row => row.delta.highlightClipFraction)) },
      shadowClip: { absolute: mean(group.map(row => row.active.shadowClipFraction)),
        delta: mean(group.map(row => row.delta.shadowClipFraction)) },
    };
  });
}
