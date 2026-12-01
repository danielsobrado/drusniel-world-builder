import { isDeepStrictEqual } from 'node:util';
import { fileHash } from './world-visual-report.mjs';
import path from 'node:path';

const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const HASH = /^[a-f0-9]{64}$/;
const validDelta = value => Number.isFinite(value) && value >= 0 && value <= 255;
const validFraction = value => Number.isFinite(value) && value >= 0 && value <= 1;
const validTiming = value => Number.isFinite(value) && value >= 0;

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
  const expected = ['baseline', ...Array.from({length:report.config.baselineRepeats - 1}, (_,i)=>'baseline-repeat-'+(i+1)),
    ...report.config.variants.map(variant=>variant.id), 'restored'];
  if (!isDeepStrictEqual(report.captures.map(capture=>capture.id), expected) ||
      new Set(expected).size !== expected.length || !validTiming(report.preparation?.wallMs) ||
      report.config.lighting.hour !== job.hour ||
      (job.expectedBiome != null && report.preparation.state?.biome !== job.expectedBiome) ||
      report.site?.pose?.id !== job.site.toLowerCase().replace('/', '-')) {
    throw new Error('Matrix job identity or capture sequence mismatch.');
  }
  for (const [index, capture] of report.captures.entries()) {
    const variant = report.config.variants.find(value=>value.id===capture.id);
    if (!isDeepStrictEqual(capture.requested,variant?.parameters ?? null) ||
        (capture.graphMode ?? 'baseline') !== (variant?.graphMode ?? 'baseline') ||
        !validTiming(capture.timings?.totalMs) ||
        (index>0 && (!validDelta(capture.difference?.meanAbsoluteRgb) || !validFraction(capture.difference?.changedPixelFraction)))) {
      throw new Error('Invalid capture parameters or measurements: '+capture.id);
    }
  }
  if (!isDeepStrictEqual(report.baselineRestoration,report.captures.at(-1).difference)) throw new Error('Missing or inconsistent restoration evidence.');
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

export async function verifyMatrixArtifacts(directory, report) {
  for (const capture of report.captures) {
    if (!ID.test(capture.id) || !HASH.test(capture.sha256 ?? '') ||
        await fileHash(path.join(directory,capture.id+'.png')) !== capture.sha256) {
      throw new Error('Matrix capture artifact missing or changed: '+capture.id);
    }
  }
}
