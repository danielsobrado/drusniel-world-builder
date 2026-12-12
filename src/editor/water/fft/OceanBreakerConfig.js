export const OCEAN_BREAKER_DEFAULTS = Object.freeze({
  enabled: false, chop: 1.25, onsetJacobian: 0.82, fullJacobian: 0.35,
  injectionPerSecond: 4, lifetimeSeconds: 2, windDriftFraction: 0.035,
  maxHistoryGapSeconds: 0.5, strength: 0.65,
});

const RANGES = Object.freeze({
  chop: [0, 3], onsetJacobian: [0.1, 1], fullJacobian: [0, 0.9],
  injectionPerSecond: [0, 20], lifetimeSeconds: [0.1, 12],
  windDriftFraction: [0, 0.15], maxHistoryGapSeconds: [0.1, 2], strength: [0, 1],
});

export function resolveOceanBreakers(source = {}) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new TypeError('water.sea.offshoreFft.breakers must be an object.');
  }
  for (const key of Object.keys(source)) {
    if (!Object.hasOwn(OCEAN_BREAKER_DEFAULTS, key)) throw new RangeError(`Unknown ocean breaker setting: ${key}.`);
  }
  const settings = { ...OCEAN_BREAKER_DEFAULTS, ...source };
  if (typeof settings.enabled !== 'boolean') throw new TypeError('ocean breakers enabled must be boolean.');
  for (const [key, [min, max]] of Object.entries(RANGES)) {
    if (!Number.isFinite(settings[key]) || settings[key] < min || settings[key] > max) {
      throw new RangeError(`Ocean breaker ${key} must be in [${min}, ${max}].`);
    }
  }
  if (settings.fullJacobian >= settings.onsetJacobian) throw new RangeError('Ocean breaker Jacobian thresholds must be ordered.');
  return Object.freeze(settings);
}

export function oceanBreakerStep(previousSeconds, currentSeconds, maxGap) {
  const elapsed = currentSeconds - previousSeconds;
  const reset = !Number.isFinite(previousSeconds) || !Number.isFinite(elapsed) || elapsed < 0 || elapsed > maxGap;
  return { reset, dt: reset ? 0 : elapsed };
}

export function breakerDensity(jacobian, settings) {
  const t = Math.max(0, Math.min(1, (settings.onsetJacobian - jacobian) /
    (settings.onsetJacobian - settings.fullJacobian)));
  return t * t * (3 - 2 * t);
}

/** Exact constant-forcing solution of dF/dt = injection·(1−F) − F/lifetime. */
export function integrateBreakerFoam(previous, density, dt, settings) {
  const rate = settings.injectionPerSecond * density;
  const loss = 1 / settings.lifetimeSeconds;
  const equilibrium = rate / (rate + loss);
  return equilibrium + (previous - equilibrium) * Math.exp(-(rate + loss) * dt);
}
