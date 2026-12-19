import { vegetationResponseDigest } from './vegetationResponseSettings.js';

export const CLOSE_GROUPS = Object.freeze(['tone', 'edge', 'hierarchy', 'optics', 'shrubDetail', 'treeDetail']);
export const PACK_VERSION = 1;

function check(ok, path) {
  if (!ok) throw new RangeError('Invalid stylizedSurface.closeFoliage.' + path);
}

function fields(data, keys, path) {
  check(data && Object.getPrototypeOf(data) === Object.prototype, path);
  for (const key of Object.keys(data)) check(keys.includes(key), path + '.' + key);
  for (const key of keys) check(Object.hasOwn(data, key), path + '.' + key);
}

function numbers(data, keys, path, max = 1) {
  fields(data, keys, path);
  for (const [k, n] of Object.entries(data)) {
    check(Number.isFinite(n) && n >= 0 && n <= max, path + '.' + k);
  }
}

const sequence = (values, size) => Array.isArray(values) && values.length === size
  && values.every(n => Number.isFinite(n) && n > 0);
const count = n => Number.isSafeInteger(n) && n >= 0;

export function parseCloseFoliage(source) {
  if (source === undefined) return null;
  fields(source, [...CLOSE_GROUPS, 'toneValues', 'edgeValues', 'normals', 'opticsValues', 'budget', 'tiers'], 'settings');
  for (const group of CLOSE_GROUPS) check(typeof source[group] === 'boolean', group);
  const { toneValues, edgeValues, normals, opticsValues, budget, tiers } = source;
  numbers(toneValues, ['clusterContrast', 'skyGradient', 'softness', 'newGrowth', 'nearCrownHeightGrade'], 'toneValues', 4);
  for (const [k, n] of Object.entries(toneValues)) check(k === 'nearCrownHeightGrade' || n <= 1, 'toneValues.' + k);
  numbers(edgeValues, ['air', 'cap'], 'edgeValues');
  check(edgeValues.air <= 0.75, 'edgeValues.air');
  numbers(opticsValues, ['highlightDetail', 'transmissionDetail', 'mapLimit'], 'opticsValues');
  fields(normals, ['metres', 'rows', 'atlas', 'flatLeafCap'], 'normals');
  check(sequence(normals.metres, 4) && normals.metres.every((n, i, a) => !i || n > a[i - 1]), 'normals.metres');
  check(Number.isFinite(normals.flatLeafCap) && normals.flatLeafCap >= 0 && normals.flatLeafCap <= 1, 'normals.flatLeafCap');
  check(Array.isArray(normals.rows) && normals.rows.length === 4, 'normals.rows');
  for (const row of [...normals.rows, normals.atlas]) {
    check(Array.isArray(row) && row.length === 4 && row.every(n => Number.isFinite(n) && n >= 0)
      && Math.abs(row.reduce((x, y) => x + y, 0) - 1) < 1e-6, 'normals.weights');
  }
  check(!normals.atlas[0] && !normals.atlas[1], 'normals.atlas');
  fields(budget, ['triangles', 'gpuBytes', 'cpuBytes', 'uploadBytesPerFrame', 'pendingReads', 'extraDraws', 'transitionSeconds'], 'budget');
  for (const [k, n] of Object.entries(budget)) {
    check(k === 'transitionSeconds' ? Number.isFinite(n) && n > 0 : count(n), 'budget.' + k);
  }
  fields(tiers, ['tree', 'shrub', 'ground'], 'tiers');
  for (const [k, row] of Object.entries(tiers)) {
    fields(row, ['extraTriangles', 'count', 'pixels', 'metres', 'prefetch'], k);
    check(count(row.extraTriangles) && count(row.count) && sequence(row.metres, 2) && sequence(row.pixels, 2)
      && row.metres[0] < row.metres[1] && row.pixels[0] > row.pixels[1]
      && Number.isFinite(row.prefetch) && row.prefetch >= row.metres[1], k);
  }
  return source;
}

export function resolveCloseFoliage(source, search, dev, parentV04) {
  const settings = parseCloseFoliage(source);
  const params = new URLSearchParams(search);
  const qa = dev && (['qaVisual', 'qaEnvironmentLooks', 'vegetationLodQa'].some(k => params.get(k) === '1') || !!params.get('qa'));
  const prefix = qa ? params.get('closeFoliage') : null;
  const omit = qa ? params.get('closeFoliageOmit') : null;
  if (qa) {
    check(params.getAll('closeFoliage').length + params.getAll('closeFoliageOmit').length <= 1, 'selector');
    check(prefix === null || /^[0-6]$/.test(prefix), 'prefix');
    check(omit === null || CLOSE_GROUPS.includes(omit), 'omit');
  }
  const muted = params.get('bakeImpostors') === '1'
    || (qa && params.has('vegetationResponse') && prefix === null && omit === null);
  const effects = Object.fromEntries(CLOSE_GROUPS.map((key, index) => [key, !!settings && !muted
    && (prefix !== null ? index < Number(prefix) : omit !== null ? key !== omit : settings[key])]));
  return { settings, prefix, omit, effects, parentV04,
    digest: vegetationResponseDigest({ settings, effects, parentV04, version: PACK_VERSION }) };
}

let state = resolveCloseFoliage(undefined, '', false, false);
const active = new Set();

export function configureCloseFoliage(config, parentV04) {
  state = resolveCloseFoliage(config, globalThis.location?.search, Boolean(import.meta.env?.DEV), parentV04);
  active.clear();
  return state;
}
export function closeControl(key) {
  if (!state.effects[key]) return null;
  active.add(key);
  return state.settings;
}
export const hierarchyOverride = () => state.prefix === null && state.omit === null ? null : state.effects.hierarchy;
export const closeFoliageState = () => ({ ...state, graphConsumers: [...active].sort() });
