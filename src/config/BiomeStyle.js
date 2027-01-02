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
  const { lake, colonies, snow } = biomeStyle;
  const { bank, rim } = lake;
  range('lake.rim.base', rim.base, 0, 1);
  range('lake.rim.gain', rim.gain, 0, 1 - rim.base);
  range('lake.rim.power', rim.power, 1, 10);
  range('lake.bank.width', bank.width, 0.05, 2);
  range('lake.bank.contact', bank.contact, 0.01, bank.width);
  range('lake.bank.height', bank.height, 0.05, 1);
  range('lake.bank.darken', bank.darken, 0, 0.4);
  range('lake.bank.smooth', bank.smooth, 0, 0.4);
  range('snow.shape', snow.shape, 0, 1);
  range('snow.frost', snow.frost, 0, 1);
  range('snow.tierStrength', snow.tierStrength, 0, 0.5);
  range('colonies.cellMeters', colonies.cellMeters, 4, 64);
  range('colonies.fullMeters', colonies.fullMeters, 1, 80);
  range('colonies.fadeMeters', colonies.fadeMeters, colonies.fullMeters + 1, 100);
  range('colonies.minOffset', colonies.minOffset, 0.1, 2);
  range('colonies.maxOffset', colonies.maxOffset, colonies.minOffset, 4);
  range('colonies.minHabitat', colonies.minHabitat, 0, 1);
  for (const [key, max] of [['attempts', 12], ['maxPerCell', 64], ['maxExtraPerChunk', 512], ['triangles', 1000000]]) {
    range('colonies.' + key, colonies[key], 1, max);
    if (!Number.isInteger(colonies[key])) throw new TypeError('Expected an integer for colonies.' + key);
  }
  if (!Array.isArray(colonies.motions) || !colonies.motions.length
    || !colonies.motions.every(motion => typeof motion === 'string' && motion !== 'rigid')) {
    throw new TypeError('Invalid forest colony motions.');
  }
  if (!Array.isArray(lake.reedTiles) || !lake.reedTiles.every(id => surface.aquaticPlants.tileIds.includes(id))) {
    throw new TypeError('Invalid lake reed tiles.');
  }
  range('lake.reedShare', lake.reedShare, 0, 1);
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
