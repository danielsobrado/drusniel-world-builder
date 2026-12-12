export const OCEAN_STORM_DEFAULTS = Object.freeze({
  enabled: false,
  shadowStrength: 0.48,
  shadowNearMeters: 6,
  shadowFarMeters: 18,
  shadowSoftnessMeters: 0.65,
  foamHistoryStrength: 0.55,
  foamHistorySeconds: 1.2,
  foamDecaySeconds: 1.5,
  faceDetailStrength: 0.32,
  faceDetailDistanceMeters: 45,
});

const RANGES = Object.freeze({
  shadowStrength: [0, 1],
  shadowNearMeters: [1, 24],
  shadowFarMeters: [2, 60],
  shadowSoftnessMeters: [0.05, 4],
  foamHistoryStrength: [0, 1],
  foamHistorySeconds: [0.2, 4],
  foamDecaySeconds: [0.2, 8],
  faceDetailStrength: [0, 1],
  faceDetailDistanceMeters: [5, 120],
});

export function resolveOceanStorm(source = {}) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new Error('water.sea.stormAppearance must be an object.');
  }
  const settings = { ...OCEAN_STORM_DEFAULTS, ...source };
  if (typeof settings.enabled !== 'boolean') throw new Error('water.sea.stormAppearance.enabled must be boolean.');
  for (const [name, [min, max]] of Object.entries(RANGES)) {
    const value = settings[name];
    if (!Number.isFinite(value) || value < min || value > max) {
      throw new RangeError(`water.sea.stormAppearance.${name} must be within [${min}, ${max}].`);
    }
  }
  if (settings.shadowNearMeters >= settings.shadowFarMeters) {
    throw new RangeError('water.sea.stormAppearance.shadowFarMeters must exceed shadowNearMeters.');
  }
  return settings;
}

export function oceanStormEnabled(settings, tier) {
  return settings.enabled && (tier === 'high' || tier === 'ultra');
}
