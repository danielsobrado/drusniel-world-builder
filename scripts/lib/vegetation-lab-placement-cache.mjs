import { candidateCacheNamespace, readCandidateCache, writeCandidateCache } from './vegetation-lab-candidate-cache.mjs';
import { TerrainBakeRecords } from './vegetation-lab-terrain-cache.mjs';

const FILE = 'prepared-placement-v1.json';
const HASH = /^[a-f0-9]{64}$/;
const BINDING = '__vegetationPlacementCache';

export async function preparePlacementCache(page, source, directory, budget) {
  if (!directory) return { report: { status: 'disabled' } };
  const environment = source?.sourceSnapshot?.candidateCacheEnvironment;
  const namespace = HASH.test(environment ?? '') &&
    candidateCacheNamespace(source, 'prepared-placement-v1:' + environment);
  if (!namespace) return { report: { status: 'frozen-environment-required' } };
  try {
    const loaded = await readCandidateCache(directory, namespace, budget, FILE);
    const records = new TerrainBakeRecords(budget, loaded.entries, record => typeof record === 'string');
    const origin = new URL(page.url()).origin;
    await page.exposeBinding(BINDING, ({ frame }, message) => {
      if (frame !== page.mainFrame() || new URL(frame.url()).origin !== origin ||
          !HASH.test(message?.key ?? '')) return null;
      if (message.operation === 'get') return records.get(message.key);
      if (message.operation === 'put') return records.put(message.key, message.record);
      return null;
    });
    const attached = await page.evaluate(name =>
      window.__editor?.terrainView?.preparedPlacement?.configureLabCache?.(message => window[name](message)) ?? false,
    BINDING);
    if (!attached) return { report: { status: 'runtime-unavailable-or-unsupported-world' } };
    return { records, report: { status: loaded.status, namespace, loadedEntries: records.entries.size, readError: loaded.error } };
  } catch (error) {
    return { report: { status: 'attach-failed', error: error.message } };
  }
}

export async function finishPlacementCache(page, directory, budget, cache) {
  if (!cache?.records) return cache?.report;
  const { records, report } = cache;
  try {
    const stats = await page.evaluate(() => {
      const cache = window.__editor?.terrainView?.preparedPlacement?.labCache;
      if (!cache?.active) return null;
      cache.dispose();
      return { ...cache.stats };
    });
    if (!stats) return { ...report, saved: false, reason: 'runtime-changed' };
    return { ...report, stats, residentEncodedBytes: records.bytes, evictions: records.evictions, saved: true,
      disk: await writeCandidateCache(directory, report.namespace, records.export(), budget, FILE) };
  } catch (error) {
    return { ...report, saved: false, error: error.message };
  }
}
