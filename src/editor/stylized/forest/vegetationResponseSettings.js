/**
 * Vegetation response controls (docs/plans/vegetation/vegetation-lighting-and-motion-2026-12-18.md, V00):
 * `stylizedSurface.vegetationResponse`. Pure data and validation; no Three.js. Absence
 * disables every effect, a partial block keeps the defaults below for omitted keys, and
 * the whole block is validated even while disabled. QA thresholds live apart, in
 * `config/qa/vegetation-response.yaml`.
 */
export const VEGETATION_RESPONSE_PATH = 'stylizedSurface.vegetationResponse';

export const VEGETATION_RESPONSE_IDS = Object.freeze(['V01', 'V02', 'V03', 'V04', 'V05', 'V06', 'V07', 'V08', 'V09']);

const SHARE = Object.freeze({ kind: 'number', min: 0, max: 1 });
const GAIN = Object.freeze({ kind: 'number', min: 0, max: 1.5 });
const POSITIVE = Object.freeze({ kind: 'number', min: 0, max: Infinity, exclusiveMin: true });
const AMPLITUDE = Object.freeze({ kind: 'number', min: 0, max: Infinity });
const NORMAL_ROW = Object.freeze({ kind: 'weights', length: 3 });

/** Schema and proposed defaults; groups map key → [rule, default]. */
const SCHEMA = Object.freeze({
  sky: { share: [SHARE, 0.14], minCanopy: [SHARE, 0.10], fullCanopy: [SHARE, 0.80], maxChannelShift: [SHARE, 0.18], overcastScale: [SHARE, 0.55] },
  gaps: {
    branchMetres: [AMPLITUDE, 0.12], leafMetres: [AMPLITUDE, 0.025], branchHz: [POSITIVE, 0.22], leafHz: [POSITIVE, 1.30],
    alongRadiansPerMetre: [POSITIVE, 0.45], acrossRadiansPerMetre: [POSITIVE, 1.6], minSunY: [SHARE, 0.12], fullSunY: [SHARE, 0.30],
    maxReceiverMetres: [POSITIVE, 6], sunBinDegrees: [POSITIVE, 2], blockerMarginMetres: [POSITIVE, 1],
  },
  optics: { young: [GAIN, 1.08], mature: [GAIN, 1.00], dry: [GAIN, 0.82], wet: [GAIN, 0.88], fern: [GAIN, 1.10], needle: [GAIN, 0.90] },
  normals: {
    nearMetres: [POSITIVE, 6], midMetres: [POSITIVE, 22], farMetres: [POSITIVE, 50],
    near: [NORMAL_ROW, [0.55, 0.35, 0.10]], mid: [NORMAL_ROW, [0.25, 0.50, 0.25]], far: [NORMAL_ROW, [0.05, 0.35, 0.60]], impostor: [NORMAL_ROW, [0, 0.20, 0.80]],
  },
  ground: { plantShare: [SHARE, 0.08], litterShare: [SHARE, 0.12], mossGain: [GAIN, 0.10] },
  wind: {
    floor: [GAIN, 0.22], edge: [GAIN, 0.65], crown: [GAIN, 1.08], exposed: [GAIN, 1.25], lee: [GAIN, 0.45],
    min: [GAIN, 0.10], max: [GAIN, 1.50], leeMetres: [POSITIVE, 8],
  },
  palette: { bodyShare: [SHARE, 0.12], saturationLimit: [SHARE, 0.08], snowFade: [SHARE, 0.70] },
  cards: {
    forest: [SHARE, 0.80], fog: [SHARE, 0.65], town: [SHARE, 0.85], enclosed: [SHARE, 0.50],
    enterSeconds: [POSITIVE, 1.0], restoreSeconds: [POSITIVE, 0.25], transitionSeconds: [POSITIVE, 0.75],
  },
  history: { movingBoost: [SHARE, 0.10], stillReduction: [SHARE, 0.05], slowPixels: [POSITIVE, 0.5], fastPixels: [POSITIVE, 4], maxReactive: [SHARE, 0.85] },
});

export const VEGETATION_RESPONSE_GROUPS = Object.freeze(Object.keys(SCHEMA));

/** Low/high pairs that must increase, and chains that must not decrease. */
const INCREASING = Object.freeze([['sky', 'minCanopy', 'fullCanopy'], ['gaps', 'minSunY', 'fullSunY'], ['history', 'slowPixels', 'fastPixels']]);
const ORDERED = Object.freeze([
  ['normals', ['nearMetres', 'midMetres', 'farMetres'], true],
  ['wind', ['min', 'floor', 'edge', 'crown', 'exposed', 'max'], false],
]);

const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));

function fail(path, message) {
  throw new Error(`Invalid editor configuration: ${path} ${message}.`);
}

function checkNumber(value, rule, path) {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(path, 'must be a finite number');
  if (value < rule.min || value > rule.max || (rule.exclusiveMin && value <= rule.min)) {
    fail(path, rule.exclusiveMin ? 'must be positive' : `must be within [${rule.min}, ${rule.max}]`);
  }
  return value;
}

function checkWeights(value, rule, path) {
  if (!Array.isArray(value) || value.length !== rule.length) fail(path, `must be ${rule.length} weights`);
  value.forEach((weight, index) => {
    if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0) fail(`${path}[${index}]`, 'must be a nonnegative finite number');
  });
  if (Math.abs(value.reduce((sum, weight) => sum + weight, 0) - 1) > 1e-6) fail(path, 'must sum to 1');
  return Object.freeze([...value]);
}

function parseGroup(group, source, path) {
  const schema = SCHEMA[group];
  if (source !== undefined && !isPlainObject(source)) fail(path, 'must be a mapping');
  for (const key of Object.keys(source ?? {})) if (!Object.hasOwn(schema, key)) fail(`${path}.${key}`, 'is not a known key');
  const result = {};
  for (const [key, [rule, fallback]] of Object.entries(schema)) {
    const value = source?.[key] ?? fallback;
    result[key] = rule.kind === 'weights' ? checkWeights(value, rule, `${path}.${key}`) : checkNumber(value, rule, `${path}.${key}`);
  }
  return Object.freeze(result);
}

function parseFeatures(source, path) {
  if (source !== undefined && !isPlainObject(source)) fail(path, 'must be a mapping');
  for (const key of Object.keys(source ?? {})) if (!VEGETATION_RESPONSE_IDS.includes(key)) fail(`${path}.${key}`, 'is not a known effect');
  return Object.freeze(Object.fromEntries(VEGETATION_RESPONSE_IDS.map(id => {
    const value = source?.[id] ?? false;
    if (typeof value !== 'boolean') fail(`${path}.${id}`, 'must be true or false');
    return [id, value];
  })));
}

function checkOrdering(settings, path) {
  for (const [group, low, high] of INCREASING) {
    if (!(settings[group][low] < settings[group][high])) fail(`${path}.${group}.${high}`, `must exceed ${low}`);
  }
  for (const [group, chain, strict] of ORDERED) {
    for (let index = 1; index < chain.length; index++) {
      const previous = settings[group][chain[index - 1]], current = settings[group][chain[index]];
      if (strict ? !(previous < current) : !(previous <= current)) {
        fail(`${path}.${group}.${chain[index]}`, `must be ${strict ? 'above' : 'at least'} ${chain[index - 1]}`);
      }
    }
  }
}

/**
 * @param {object | undefined} source `stylizedSurface.vegetationResponse`
 * @returns {Readonly<{enabled: boolean, features: Readonly<Record<string, boolean>>}> & Record<string, object>}
 */
export function parseVegetationResponseSettings(source, path = VEGETATION_RESPONSE_PATH) {
  if (source !== undefined && source !== null && !isPlainObject(source)) fail(path, 'must be a mapping');
  const block = source ?? {};
  for (const key of Object.keys(block)) {
    if (key !== 'enabled' && key !== 'features' && !Object.hasOwn(SCHEMA, key)) fail(`${path}.${key}`, 'is not a known key');
  }
  const enabled = block.enabled ?? false;
  if (typeof enabled !== 'boolean') fail(`${path}.enabled`, 'must be true or false');
  const settings = { enabled, features: parseFeatures(block.features, `${path}.features`) };
  for (const group of VEGETATION_RESPONSE_GROUPS) settings[group] = parseGroup(group, block[group], `${path}.${group}`);
  checkOrdering(settings, path);
  return Object.freeze(settings);
}

export const DEFAULT_VEGETATION_RESPONSE_SETTINGS = parseVegetationResponseSettings(undefined);

/** Stable key-sorted serialization, so equal settings give equal digests. */
export function canonicalVegetationResponse(settings) {
  const sort = value => Array.isArray(value) ? value.map(sort)
    : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sort(value[key])])) : value;
  return JSON.stringify(sort(settings));
}

/** 64-bit FNV-1a over the canonical form; synchronous and identical in Node and browsers. */
export function vegetationResponseDigest(settings) {
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(canonicalVegetationResponse(settings))) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, '0');
}
