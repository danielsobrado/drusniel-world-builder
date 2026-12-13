export const OCEAN_FFT_ADAPTIVE_DEFAULTS = Object.freeze({
  enabled: false,
  enterHeightMeters: 60,
  exitHeightMeters: 40,
  enterFrameMs: 22,
  exitFrameMs: 18,
  pressureHoldMs: 500,
  recoveryHoldMs: 1000,
  maxSampleGapMs: 250,
  reducedUpdateHz: 20,
  protectedWindSpeed: 18,
});

const RANGES = Object.freeze({
  enterHeightMeters: [1, 10000], exitHeightMeters: [0, 10000],
  enterFrameMs: [5, 100], exitFrameMs: [4, 100],
  pressureHoldMs: [0, 10000], recoveryHoldMs: [0, 10000],
  maxSampleGapMs: [101, 1000], reducedUpdateHz: [10, 60], protectedWindSpeed: [1, 60],
});

export function resolveOceanFftAdaptive(source = {}) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw new TypeError('ocean FFT adaptive must be an object.');
  for (const key of Object.keys(source)) {
    if (!Object.hasOwn(OCEAN_FFT_ADAPTIVE_DEFAULTS, key)) throw new RangeError(`Unknown ocean FFT adaptive setting: ${key}.`);
  }
  const settings = { ...OCEAN_FFT_ADAPTIVE_DEFAULTS, ...source };
  if (typeof settings.enabled !== 'boolean') throw new TypeError('ocean FFT adaptive enabled must be boolean.');
  for (const [key, [min, max]] of Object.entries(RANGES)) {
    if (!Number.isFinite(settings[key]) || settings[key] < min || settings[key] > max) {
      throw new RangeError(`Ocean FFT adaptive ${key} must be in [${min}, ${max}].`);
    }
  }
  if (settings.exitHeightMeters >= settings.enterHeightMeters || settings.exitFrameMs >= settings.enterFrameMs) {
    throw new RangeError('Ocean FFT adaptive exit thresholds must be lower than enter thresholds.');
  }
  return Object.freeze(settings);
}
