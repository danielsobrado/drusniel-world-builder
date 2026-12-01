const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export function expandVegetationMatrix(source, catalog, resolveSite) {
  if (source?.schemaVersion !== 1 || !Array.isArray(source.cases) ||
      !source.cases.length || source.cases.length > 64) throw new Error('Invalid vegetation matrix.');
  const ids = new Set(), jobs = [];
  for (const item of source.cases) {
    if (!item || !ID.test(item.id ?? '') || ids.has(item.id) ||
        !Array.isArray(item.hours) || !item.hours.length || item.hours.length > 8 ||
        new Set(item.hours).size !== item.hours.length ||
        !item.hours.every(hour => Number.isFinite(hour) && hour >= 0 && hour < 24)) {
      throw new Error('Invalid vegetation matrix case: ' + item?.id);
    }
    ids.add(item.id);
    const site = resolveSite(catalog, item.site);
    for (const hour of item.hours) jobs.push({
      id: item.id + '-h' + String(hour).replace('.', '_'),
      site: item.site, hour, label: site.label, expectedBiome: site.expectedBiome,
    });
  }
  if (jobs.length > 128) throw new Error('Vegetation matrix exceeds job budget.');
  return jobs;
}

export function summarizeVegetationRun(job, report) {
  if (report?.status !== 'captured' || !report.sourceStable || report.errors?.count !== 0 ||
      !Array.isArray(report.captures) || report.captures[0]?.id !== 'baseline' ||
      report.captures.at(-1)?.id !== 'restored') throw new Error('Incomplete vegetation matrix run.');
  const repeats = report.captures.filter(capture => capture.id.startsWith('baseline-repeat-'));
  if (repeats.length !== report.config.baselineRepeats - 1 ||
      repeats.some(capture => !Number.isFinite(capture.difference?.meanAbsoluteRgb))) throw new Error('Missing A/A calibration.');
  const noise = Math.max(...repeats.map(capture => capture.difference.meanAbsoluteRgb));
  const variants = report.captures.filter(capture => capture.id !== 'baseline' &&
    capture.id !== 'restored' && !capture.id.startsWith('baseline-repeat-')).map(capture => {
    const delta = capture.difference?.meanAbsoluteRgb;
    if (!Number.isFinite(delta) || !Number.isFinite(capture.timings?.totalMs)) throw new Error('Missing variant measurements.');
    return { id: capture.id, delta, changedPixelFraction: capture.difference.changedPixelFraction,
      aboveNoise: delta > noise, totalMs: capture.timings.totalMs };
  });
  return { ...job, status: 'captured', source: report.source, adapter: report.adapter,
    preparationMs: report.preparation.wallMs, noise, restoration: report.baselineRestoration,
    variants, caches: { candidate: report.candidateCache, terrain: report.terrainBakeCache,
      placement: report.placementCache, surface: report.surfaceCache } };
}
