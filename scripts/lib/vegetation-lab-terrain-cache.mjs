import { candidateCacheNamespace, readCandidateCache, writeCandidateCache } from './vegetation-lab-candidate-cache.mjs';

const FILE = 'terrain-material-v1.json';
const HASH = /^[a-f0-9]{64}$/;
const CHANNELS = ['macroTint', 'terrainShape', 'materialWeights', 'wetnessShoreline', 'farColor', 'farNormal', 'canopyWater'];
const BINDING = '__vegetationTerrainCache';

function validTerrainRecord(record) {
  return Boolean(record && typeof record === 'object' &&
    Object.keys(record).length === CHANNELS.length &&
    CHANNELS.every(name => typeof record[name] === 'string'));
}

export class TerrainBakeRecords {
  constructor(budget, entries = [], validate = validTerrainRecord) {
    this.validate = validate;
    this.budget = budget;
    this.entries = new Map();
    this.bytes = 0;
    this.evictions = 0;
    for (const pair of entries) {
      if (Array.isArray(pair) && pair.length === 2) this.put(...pair);
    }
  }

  put(key, record) {
    if (!HASH.test(key ?? '') || !this.validate(record)) return false;
    const size = Buffer.byteLength(JSON.stringify([key, record])) + 1;
    if (size > this.budget.maxBytes) return false;
    const old = this.entries.get(key);
    if (old) { this.bytes -= old.size; this.entries.delete(key); }
    this.entries.set(key, { record, size });
    this.bytes += size;
    while (this.entries.size > this.budget.maxEntries || this.bytes > this.budget.maxBytes) {
      const oldest = this.entries.keys().next().value;
      this.bytes -= this.entries.get(oldest).size;
      this.entries.delete(oldest);
      this.evictions++;
    }
    return true;
  }

  get(key) {
    const item = this.entries.get(key);
    if (!item) return null;
    this.entries.delete(key);
    this.entries.set(key, item);
    return item.record;
  }

  export() {
    return [...this.entries].map(([key, item]) => [key, item.record]);
  }
}

export async function prepareTerrainCache(page, source, directory, budget) {
  if (!directory) return { report: { status: 'disabled' } };
  const environment = source?.sourceSnapshot?.candidateCacheEnvironment;
  const namespace = HASH.test(environment ?? '') &&
    candidateCacheNamespace(source, 'terrain-material-v1:' + environment);
  if (!namespace) return { report: { status: 'frozen-environment-required' } };
  try {
    const loaded = await readCandidateCache(directory, namespace, budget, FILE);
    const records = new TerrainBakeRecords(budget, loaded.entries);
    const origin = new URL(page.url()).origin;
    await page.exposeBinding(BINDING, ({ frame }, message) => {
      if (frame !== page.mainFrame() || new URL(frame.url()).origin !== origin ||
          !HASH.test(message?.key ?? '')) return null;
      if (message.operation === 'get') return records.get(message.key);
      if (message.operation === 'put') return records.put(message.key, message.record);
      return null;
    });
    const attached = await page.evaluate(name => {
      const runtime = window.__editor?.terrainView?.materialBakeRuntime;
      return runtime?.configureLabCache?.(message => window[name](message)) ?? false;
    }, BINDING);
    if (!attached) return { report: { status: 'runtime-unavailable' } };
    return { records, report: { status: loaded.status, namespace, loadedEntries: records.entries.size, readError: loaded.error } };
  } catch (error) {
    return { report: { status: 'attach-failed', error: error.message } };
  }
}

export async function finishTerrainCache(page, directory, budget, cache) {
  if (!cache?.records) return cache?.report;
  const { records, report } = cache;
  try {
    const stats = await page.evaluate(() => {
      const cache = window.__editor?.terrainView?.materialBakeRuntime?.labCache;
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
