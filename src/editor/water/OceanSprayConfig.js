export const OCEAN_SPRAY_DEFAULTS = Object.freeze({
  enabled: false,
  highMaxDroplets: 384,
  ultraMaxDroplets: 1024,
  highMaxMist: 48,
  ultraMaxMist: 128,
  radiusMeters: 56,
  cameraHeightLimitMeters: 28,
  updateHz: 10,
  probesPerStep: 32,
  cellMeters: 6,
  maxEventsPerStep: 4,
  minimumStorm: 0.45,
  minimumCrest: 0.62,
  minimumDepthMeters: 14,
  minimumShoreMeters: 40,
  dropletsPerEvent: 12,
  mistPerEvent: 3,
  windDriftFraction: 0.38,
  maxGapSeconds: 0.5,
});

const RANGES = Object.freeze({
  highMaxDroplets: [0, 2048], ultraMaxDroplets: [0, 4096],
  highMaxMist: [0, 256], ultraMaxMist: [0, 512],
  radiusMeters: [12, 96], cameraHeightLimitMeters: [4, 80],
  updateHz: [2, 20], probesPerStep: [4, 64], cellMeters: [3, 12],
  maxEventsPerStep: [1, 8], minimumStorm: [0, 0.95], minimumCrest: [0.2, 0.98],
  minimumDepthMeters: [7, 100], minimumShoreMeters: [24, 48],
  dropletsPerEvent: [1, 24], mistPerEvent: [0, 6], windDriftFraction: [0, 0.8],
  maxGapSeconds: [0.2, 2],
});
const INTEGERS = ['highMaxDroplets', 'ultraMaxDroplets', 'highMaxMist', 'ultraMaxMist',
  'updateHz', 'probesPerStep', 'maxEventsPerStep', 'dropletsPerEvent', 'mistPerEvent'];

export function resolveOceanSpray(source = {}) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw new TypeError('water.sea.oceanSpray must be an object.');
  for (const key of Object.keys(source)) {
    if (!Object.hasOwn(OCEAN_SPRAY_DEFAULTS, key)) throw new RangeError(`Unknown ocean spray setting: ${key}.`);
  }
  const settings = { ...OCEAN_SPRAY_DEFAULTS, ...source };
  if (typeof settings.enabled !== 'boolean') throw new TypeError('ocean spray enabled must be boolean.');
  for (const [key, [min, max]] of Object.entries(RANGES)) {
    if (!Number.isFinite(settings[key]) || settings[key] < min || settings[key] > max
      || (INTEGERS.includes(key) && !Number.isInteger(settings[key]))) {
      throw new RangeError(`Ocean spray ${key} must be in [${min}, ${max}].`);
    }
  }
  if (settings.highMaxMist > settings.highMaxDroplets || settings.ultraMaxMist > settings.ultraMaxDroplets
    || settings.highMaxDroplets > settings.ultraMaxDroplets || settings.highMaxMist > settings.ultraMaxMist
    || settings.maxEventsPerStep > settings.probesPerStep) throw new RangeError('Ocean spray capacities must be ordered.');
  return Object.freeze(settings);
}

export function oceanSprayEnabled(settings, tier) {
  return settings.enabled && ((tier === 'high' && settings.highMaxDroplets > 0)
    || (tier === 'ultra' && settings.ultraMaxDroplets > 0));
}
