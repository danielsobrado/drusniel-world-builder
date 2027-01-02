function range(name, value, min, max) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`biomeStyle.${name} must be between ${min} and ${max}.`);
  }
}

export function configureBiomeStyle(surface) {
  const { biomeStyle, enhancements } = surface;
  const { controlTrailWidth, air, shrubs } = biomeStyle;
  range('controlTrailWidth', controlTrailWidth, 0.001, 1);
  range('air.start', air.start, 0, 500);
  range('air.end', air.end, air.start + 1, 2000);
  range('air.canopyBoost', air.canopyBoost, 0, 0.2);
  for (const [key, gain] of Object.entries(air.gain)) range('air.gain.' + key, gain, 0, 0.3);
  range('shrubs.patchMeters', shrubs.patchMeters, 1, 128);
  range('shrubs.dominantShare', shrubs.dominantShare, 0, 1);
  range('shrubs.scaleVariation', shrubs.scaleVariation, 0, 0.5);
  if (!enhancements.naturalTracks) surface.path.naturalTrail.width = controlTrailWidth;
  if (enhancements.regionalAir) surface.sky.sunHaze.middle = air;
}

export function middleAirGain(settings, weights) {
  if (!settings) return 0;
  let gain = 0, total = 0;
  for (const [key, amount] of Object.entries(settings.gain)) {
    const weight = weights[key] ?? 0;
    gain += weight * amount;
    total += weight;
  }
  return total > 0 ? gain / total : 0;
}
