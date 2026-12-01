import { candidateCacheNamespace, readCandidateCache, writeCandidateCache } from './vegetation-lab-candidate-cache.mjs';

const KINDS = ['canopy', 'wsc'];
const HASH = /^[a-f0-9]{64}$/;
const file = kind => 'visual-' + kind + '-v1.json';

export async function prepareSurfaceCache(context, source, directory, budget) {
  if (!directory) return { status: 'disabled' };
  const environment = source?.sourceSnapshot?.candidateCacheEnvironment;
  const namespace = HASH.test(environment ?? '') &&
    candidateCacheNamespace(source, 'surface-exact-v1:' + environment);
  if (!namespace) return { status: 'frozen-environment-required' };
  try {
    const state = {}, reports = {};
    for (const kind of KINDS) {
      const loaded = await readCandidateCache(directory, namespace, budget[kind], file(kind));
      const entries = loaded.entries.filter(pair => Array.isArray(pair) && pair.length === 2 &&
        pair.every(value => typeof value === 'string'));
      state[kind] = { ...budget[kind], entries };
      reports[kind] = { status: loaded.status, loadedEntries: entries.length, readError: loaded.error };
    }
    await context.addInitScript(value => {
      if (window === window.top && new URL(location.href).searchParams.get('qaVisual') === '1') {
        Object.defineProperty(window, '__vegetationExactCache', { value, configurable: true });
      }
    }, state);
    return { status: 'prepared', namespace, caches: reports };
  } catch (error) {
    return { status: 'attach-failed', error: error.message };
  }
}

export async function finishSurfaceCache(page, directory, budget, report) {
  if (!report?.namespace) return report;
  try {
    const caches = await page.evaluate(() => Object.fromEntries(
      Object.entries(window.__vegetationExactCache ?? {}).map(([kind, state]) => [kind, state.cache?.export() ?? null]),
    ));
    for (const kind of KINDS) {
      const result = caches[kind];
      if (!result) continue;
      const { entries, ...stats } = result;
      try {
        report.caches[kind] = { ...report.caches[kind], ...stats, saved: true,
          disk: await writeCandidateCache(directory, report.namespace, entries, budget[kind], file(kind)) };
      } catch (error) {
        report.caches[kind] = { ...report.caches[kind], ...stats, saved: false, error: error.message };
      }
    }
    return report;
  } catch (error) {
    return { ...report, status: 'export-failed', error: error.message };
  }
}
