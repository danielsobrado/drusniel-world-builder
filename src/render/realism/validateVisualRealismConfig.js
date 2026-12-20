// Strict validation of config/visual-realism.yaml (P0 contract,
// docs/plans/visual-realism/01-contracts-2026-12-20.md). Every rejection names the YAML
// path and the actual value; the result is deep-frozen.

export const VISUAL_FEATURES = Object.freeze([
  'recipes', 'surfaceDetail', 'conditions', 'spatialLight', 'atmosphere', 'relief',
  'roomEnvironment', 'optics', 'plantResponse', 'effects', 'stability',
]);
/** Tiers from most to least capable. */
export const VISUAL_TIERS = Object.freeze(['desktop', 'reduced', 'fallback']);
export const VISUAL_LIMIT_KEYS = Object.freeze(['extraMiB', 'uploadKiB', 'workerJobs', 'surfaces', 'localProbes', 'fxSlots']);
const INTEGER_LIMITS = new Set(['workerJobs', 'surfaces', 'localProbes', 'fxSlots']);
const PHASES = Object.freeze(['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10', 'P11']);
const TOP_KEYS = Object.freeze(['schemaVersion', 'enabled', 'profile', 'features', 'limits', 'parameters']);

function fail(path, message, value) {
  let shown;
  try { shown = JSON.stringify(value); } catch { shown = String(value); }
  throw new Error(`config/visual-realism.yaml ${path}: ${message} (got ${shown ?? String(value)})`);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requireObject(value, path) {
  if (!isPlainObject(value)) fail(path, 'must be a mapping', value);
  return value;
}

function exactKeys(value, keys, path) {
  for (const key of Object.keys(value)) if (!keys.includes(key)) fail(`${path}.${key}`, 'unknown key', value[key]);
  for (const key of keys) if (!(key in value)) fail(`${path}.${key}`, 'is required', undefined);
}

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

function checkNumberBySuffix(key, value, path) {
  if (!Number.isFinite(value)) fail(path, 'must be a finite number', value);
  if (/(Fraction|Percent)$/.test(key) && (value < 0 || value > 1)) fail(path, 'must lie in [0, 1]', value);
  if (/(Side|Resolution)$/.test(key) && !(Number.isInteger(value) && value > 0 && (value & (value - 1)) === 0)) {
    fail(path, 'must be a power of two', value);
  }
  if (/(MiB|KiB|Bytes|Ms|Budget)$/.test(key) && value < 0) fail(path, 'must not be negative', value);
}

function checkParameterValue(key, value, path) {
  if (typeof value === 'number') return checkNumberBySuffix(key, value, path);
  if (typeof value === 'string' || typeof value === 'boolean') return undefined;
  if (Array.isArray(value)) {
    if (key.endsWith('Range')) {
      if (value.length !== 2) fail(path, 'a range must be [min, max]', value);
      value.forEach((v, i) => checkNumberBySuffix(key, v, `${path}[${i}]`));
      if (!(value[0] <= value[1])) fail(path, 'range must be ordered', value);
      return undefined;
    }
    const ids = new Set();
    value.forEach((item, i) => {
      if (isPlainObject(item) && 'id' in item) {
        if (ids.has(item.id)) fail(`${path}[${i}].id`, 'duplicate row ID', item.id);
        ids.add(item.id);
      }
      checkParameterValue(key, item, `${path}[${i}]`);
    });
    return undefined;
  }
  if (isPlainObject(value)) {
    for (const [childKey, child] of Object.entries(value)) checkParameterValue(childKey, child, `${path}.${childKey}`);
    return undefined;
  }
  return fail(path, 'unsupported value', value);
}

function validateLimits(limits) {
  requireObject(limits, 'limits');
  exactKeys(limits, VISUAL_TIERS, 'limits');
  for (const tier of VISUAL_TIERS) {
    const row = requireObject(limits[tier], `limits.${tier}`);
    exactKeys(row, VISUAL_LIMIT_KEYS, `limits.${tier}`);
    for (const key of VISUAL_LIMIT_KEYS) {
      const value = row[key];
      const path = `limits.${tier}.${key}`;
      if (!Number.isFinite(value)) fail(path, 'must be a finite number', value);
      if (value < 0) fail(path, 'must not be negative', value);
      if (INTEGER_LIMITS.has(key) && !Number.isInteger(value)) fail(path, 'must be an integer', value);
    }
  }
  for (let i = 1; i < VISUAL_TIERS.length; i += 1) {
    const higher = limits[VISUAL_TIERS[i - 1]];
    const lower = limits[VISUAL_TIERS[i]];
    for (const key of VISUAL_LIMIT_KEYS) {
      if (lower[key] > higher[key]) {
        fail(`limits.${VISUAL_TIERS[i]}.${key}`, `must not exceed limits.${VISUAL_TIERS[i - 1]}.${key} (${higher[key]})`, lower[key]);
      }
    }
  }
}

/** Validate a parsed visual-realism YAML document and return a deep-frozen copy. */
export function validateVisualRealismConfig(source) {
  const config = structuredClone(requireObject(source, '(root)'));
  for (const key of Object.keys(config)) if (!TOP_KEYS.includes(key)) fail(key, 'unknown key', config[key]);
  if (config.schemaVersion !== 1) fail('schemaVersion', 'must be 1', config.schemaVersion);
  if (typeof config.enabled !== 'boolean') fail('enabled', 'must be a boolean', config.enabled);
  if (config.profile !== 'auto' && !VISUAL_TIERS.includes(config.profile)) {
    fail('profile', `must be auto or one of ${VISUAL_TIERS.join(', ')}`, config.profile);
  }
  requireObject(config.features, 'features');
  exactKeys(config.features, VISUAL_FEATURES, 'features');
  for (const key of VISUAL_FEATURES) {
    if (typeof config.features[key] !== 'boolean') fail(`features.${key}`, 'must be a boolean', config.features[key]);
  }
  validateLimits(config.limits);
  config.parameters ??= {};
  requireObject(config.parameters, 'parameters');
  for (const [phase, rows] of Object.entries(config.parameters)) {
    if (!PHASES.includes(phase)) fail(`parameters.${phase}`, `unknown phase (expected ${PHASES.join(', ')})`, rows);
    for (const [rowId, row] of Object.entries(requireObject(rows, `parameters.${phase}`))) {
      checkParameterValue(rowId, row, `parameters.${phase}.${rowId}`);
    }
  }
  return deepFreeze(config);
}
