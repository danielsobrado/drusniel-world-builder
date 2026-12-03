/**
 * YAML-driven geological mountain profiles (M2).
 *
 * Validates `config/mountain-profiles.yaml`, smoothly blends profile parameters
 * across geological transitions, and classifies Azgaar climate/biome signals
 * into normalized profile weights.
 */

import { resolveRidgeSkeletonConfig } from './MountainRidgeSkeleton.js';
import { resolveCatchmentConfig } from './CanonicalCatchmentField.js';

export const MOUNTAIN_PROFILE_NAMES = Object.freeze([
  'alpine',
  'ancient',
  'forested',
  'desert',
  'glaciated',
  'volcanic',
]);

const NUMERIC_PROFILE_KEYS = Object.freeze([
  'upliftMeters',
  'ridgeSharpness',
  'massifWavelengthMeters',
  'primaryRidgeWavelengthMeters',
  'secondaryRidgeWavelengthMeters',
  'ravineWavelengthMeters',
  'fluvialErodibility',
  'areaExponent',
  'slopeExponent',
  'valleyWidthFactor',
  'valleyUShape',
  'thermalTalusSlope',
  'thermalStrength',
  'foothillStrength',
  'terraceStrength',
  'craterStrength',
  'treelineMeters',
  'snowLineMeters',
  'rockSlopeStart',
]);

const POSITIVE_KEYS = new Set([
  'upliftMeters',
  'ridgeSharpness',
  'massifWavelengthMeters',
  'primaryRidgeWavelengthMeters',
  'secondaryRidgeWavelengthMeters',
  'ravineWavelengthMeters',
  'thermalTalusSlope',
  'treelineMeters',
  'snowLineMeters',
  'rockSlopeStart',
]);

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

function assertPositive(value, path) {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Invalid mountain profile configuration: ${path} must be a positive number.`);
  }
  return value;
}

function assertNonNegative(value, path) {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`Invalid mountain profile configuration: ${path} must be a non-negative number.`);
  }
  return value;
}

function validateProfile(name, raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`Invalid mountain profile configuration: profiles.${name} must be an object.`);
  }
  if (typeof raw.label !== 'string' || raw.label.trim() === '') {
    throw new Error(`Invalid mountain profile configuration: profiles.${name}.label must be a non-empty string.`);
  }
  if (!Array.isArray(raw.targetReliefMeters) || raw.targetReliefMeters.length !== 2) {
    throw new Error(`Invalid mountain profile configuration: profiles.${name}.targetReliefMeters must be [min, max].`);
  }
  const minRelief = assertPositive(raw.targetReliefMeters[0], `profiles.${name}.targetReliefMeters[0]`);
  const maxRelief = assertPositive(raw.targetReliefMeters[1], `profiles.${name}.targetReliefMeters[1]`);
  if (maxRelief < minRelief) {
    throw new Error(`Invalid mountain profile configuration: profiles.${name}.targetReliefMeters[1] must be >= [0].`);
  }
  const resolved = {
    name,
    label: raw.label,
    targetReliefMeters: Object.freeze([minRelief, maxRelief]),
  };
  for (const key of NUMERIC_PROFILE_KEYS) {
    const path = `profiles.${name}.${key}`;
    resolved[key] = POSITIVE_KEYS.has(key)
      ? assertPositive(raw[key], path)
      : assertNonNegative(raw[key], path);
  }
  return Object.freeze(resolved);
}

/** Validates and freezes `config/mountain-profiles.yaml`. */
export function resolveMountainProfiles(source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new Error('Invalid mountain profile configuration: root must be an object.');
  }
  if (source.schemaVersion !== 1) {
    throw new Error('Invalid mountain profile configuration: schemaVersion must be 1.');
  }
  const defaults = source.regionDefaults;
  if (!defaults || typeof defaults !== 'object') {
    throw new Error('Invalid mountain profile configuration: regionDefaults must be an object.');
  }
  const regionSizeMeters = assertPositive(defaults.regionSizeMeters, 'regionDefaults.regionSizeMeters');
  const sampleSpacingMeters = assertPositive(defaults.sampleSpacingMeters, 'regionDefaults.sampleSpacingMeters');
  const boundaryOverlapSamples = assertNonNegative(
    defaults.boundaryOverlapSamples ?? 16,
    'regionDefaults.boundaryOverlapSamples',
  );
  const coreSamples = regionSizeMeters / sampleSpacingMeters;
  const maxPreparedRegions = defaults.maxPreparedRegions ?? 8;
  const decodedRegionLimit = defaults.decodedRegionLimit ?? 4;
  const prepareOnImport = defaults.prepareOnImport ?? false;
  const automaticRegionCount = defaults.automaticRegionCount ?? Math.min(2, maxPreparedRegions);
  const persistentCacheRegions = defaults.persistentCacheRegions ?? 16;
  const minimumRawHeight = defaults.minimumRawHeight ?? 55;
  if (!Number.isSafeInteger(coreSamples) || coreSamples < 16
      || !Number.isSafeInteger(boundaryOverlapSamples) || boundaryOverlapSamples < 1
      || boundaryOverlapSamples * 2 >= coreSamples
      || !Number.isSafeInteger(maxPreparedRegions) || maxPreparedRegions < 1
      || !Number.isSafeInteger(decodedRegionLimit) || decodedRegionLimit < 1
      || typeof prepareOnImport !== 'boolean'
      || !Number.isSafeInteger(automaticRegionCount) || automaticRegionCount < 1 || automaticRegionCount > maxPreparedRegions
      || !Number.isSafeInteger(persistentCacheRegions) || persistentCacheRegions < 1 || persistentCacheRegions > 64
      || !Number.isFinite(minimumRawHeight) || minimumRawHeight < 20 || minimumRawHeight > 100) {
    throw new Error('Invalid mountain region size, overlap, or residency budget.');
  }
  if (!source.profiles || typeof source.profiles !== 'object') {
    throw new Error('Invalid mountain profile configuration: profiles must be an object.');
  }
  const profiles = {};
  for (const name of MOUNTAIN_PROFILE_NAMES) {
    profiles[name] = validateProfile(name, source.profiles[name]);
  }
  return Object.freeze({
    schemaVersion: 1,
    regionDefaults: Object.freeze({
      regionSizeMeters,
      sampleSpacingMeters,
      boundaryOverlapSamples,
      maxPreparedRegions,
      decodedRegionLimit,
      prepareOnImport,
      automaticRegionCount,
      persistentCacheRegions,
      minimumRawHeight,
    }),
    ridgeSkeleton: resolveRidgeSkeletonConfig(source.ridgeSkeleton),
    catchment: resolveCatchmentConfig(source.catchment),
    profiles: Object.freeze(profiles),
  });
}

/**
 * Smoothly blends multiple geological mountain profiles by normalized weights.
 * Used across regional transitions so geological boundaries never create seams.
 */
export function blendMountainProfiles(catalog, weights) {
  const profiles = catalog.profiles ?? catalog;
  let totalWeight = 0;
  for (const name of MOUNTAIN_PROFILE_NAMES) {
    const w = Number(weights?.[name] ?? 0);
    if (Number.isFinite(w) && w > 0) totalWeight += w;
  }
  if (!(totalWeight > 0)) return profiles.alpine;

  const blended = { name: 'blended', label: 'Blended mountain profile' };
  let minRelief = 0;
  let maxRelief = 0;
  for (const key of NUMERIC_PROFILE_KEYS) blended[key] = 0;

  for (const name of MOUNTAIN_PROFILE_NAMES) {
    const w = Number(weights?.[name] ?? 0);
    if (!(w > 0)) continue;
    const share = w / totalWeight;
    const profile = profiles[name];
    minRelief += profile.targetReliefMeters[0] * share;
    maxRelief += profile.targetReliefMeters[1] * share;
    for (const key of NUMERIC_PROFILE_KEYS) {
      blended[key] += profile[key] * share;
    }
  }
  blended.targetReliefMeters = Object.freeze([minRelief, maxRelief]);
  return Object.freeze(blended);
}

/**
 * Classifies Azgaar biome, climate, and geological signals into smooth,
 * normalized mountain profile weights (sum = 1).
 *
 * Azgaar standard biomes:
 * 1 Hot desert, 2 Cold desert, 3 Savanna, 4 Grassland,
 * 5-8 Forests, 9 Taiga, 10 Tundra, 11 Glacier, 12 Wetland.
 */
export function classifyMountainProfileWeights({
  biomeId = 4,
  temperatureC = 5,
  precipitation = 45,
  elevationFraction = 0.6,
  ruggedness = 0.5,
  volcanicPotential = 0,
} = {}) {
  const arid = clamp((28 - precipitation) / 24, 0, 1)
    + (biomeId === 1 || biomeId === 2 ? 0.85 : 0);
  const cold = clamp((-temperatureC + 2) / 14, 0, 1)
    + (biomeId === 10 || biomeId === 11 ? 0.8 : 0);
  const forestedBiome = (biomeId >= 5 && biomeId <= 9) ? 1 : 0;
  const moist = clamp((precipitation - 25) / 50, 0, 1);

  const raw = {
    glaciated: Math.max(0, cold * (0.45 + elevationFraction * 0.75)),
    desert: Math.max(0, arid * (0.65 + (1 - moist) * 0.45)),
    forested: Math.max(0, (forestedBiome * 0.85 + moist * 0.45) * (1 - clamp(cold * 0.5, 0, 0.8))),
    ancient: Math.max(0, (1 - ruggedness) * 0.85 * (1 - elevationFraction * 0.5)),
    alpine: Math.max(0.15, elevationFraction * 0.75 + ruggedness * 0.65),
    volcanic: Math.max(0, clamp(volcanicPotential, 0, 1) * 1.4),
  };

  let sum = 0;
  for (const name of MOUNTAIN_PROFILE_NAMES) sum += raw[name];
  const weights = {};
  for (const name of MOUNTAIN_PROFILE_NAMES) {
    weights[name] = sum > 0 ? raw[name] / sum : (name === 'alpine' ? 1 : 0);
  }
  return Object.freeze(weights);
}
