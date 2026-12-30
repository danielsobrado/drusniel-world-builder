const KEYS = ['cache', 'lanes', 'loadingLanes', 'cacheMiB', 'maxRecordMiB', 'bakedSurfaces'];
const SURFACE_SOURCES = Object.freeze(['files', 'runtime']);
const MIB = 2 ** 20;
/** Terrain takes most of the cores already, so more threads here would slow the ground a player walks onto. */
const MOST_LANES = 2;
const lanesFor = (cores) => Math.min(MOST_LANES, Math.max(1, Math.floor((cores - 1) / 4)));

function oneOf(value, name, choices) {
  if (!choices.includes(value)) throw new Error(`labs.${name} must be one of ${choices.join(', ')}.`);
  return value;
}

function positive(value, name, { whole = false } = {}) {
  if (!(whole ? Number.isSafeInteger(value) : Number.isFinite(value)) || value <= 0) throw new Error(`labs.${name} must be a ${whole ? 'whole ' : ''}number above zero.`);
  return value;
}

/**
 * config/labs.yaml as the options of `createLabBuilder`, and what towns take from the labs.
 *
 * @param {object} source
 * @param {{ search?: string, cores?: number, derivedCache?: object }} surroundings `derivedCache` is that block of
 *   editor.config.yaml: lab meshes are a part of its budget, and are kept only where it is on
 */
export function resolveLabsConfig(source, { search = '', cores = 4, derivedCache } = {}) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw new Error('labs must be an object.');
  for (const key of Object.keys(source)) if (!KEYS.includes(key)) throw new Error(`labs.${key} is not a setting.`);
  if (typeof source.cache !== 'boolean') throw new Error('labs.cache must be boolean.');
  const lanes = source.lanes === 'auto' ? lanesFor(cores) : positive(source.lanes, 'lanes', { whole: true });
  const loadingLanes = positive(source.loadingLanes, 'loadingLanes', { whole: true });
  const domainBytes = positive(source.cacheMiB, 'cacheMiB') * MIB, maxRecordBytes = positive(source.maxRecordMiB, 'maxRecordMiB') * MIB;
  const wanted = new URLSearchParams(search), { persistent } = derivedCache ?? {};
  const asked = wanted.get('labCache'), cached = (asked === null ? source.cache : asked !== '0') && wanted.get('ddc') !== '0';
  const kept = cached && derivedCache?.enabled !== false && persistent?.enabled;
  const configured = oneOf(source.bakedSurfaces, 'bakedSurfaces', SURFACE_SOURCES), asking = wanted.get('surfaces');
  const bakedSurfaces = SURFACE_SOURCES.includes(asking) ? asking : configured;
  return Object.freeze({ lanes, loadingLanes, bakedSurfaces, cache: kept ? Object.freeze({
    maxBytes: persistent.maxBytes, highWatermark: persistent.highWatermark, lowWatermark: persistent.lowWatermark,
    compression: derivedCache.records?.compression ?? 'auto', domainBytes, maxRecordBytes,
  }) : null });
}
