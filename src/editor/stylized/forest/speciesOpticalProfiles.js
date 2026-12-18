const UNIT_KEYS = new Set([
  'transmission', 'thickness', 'normalBlend', 'impostorNormalBlend',
  'wrapDiffuse', 'rimGlow', 'puffStrength', 'rimRuffle',
  'occlusionStrength', 'minimumVisibility', 'wetStrength', 'wetRoughness', 'needleSpecular',
]);

function plain(value) {
  return value !== null && typeof value === 'object' &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value));
}

export function validateOpticalProfile(profile, label = 'opticalProfile') {
  if (profile === undefined) return {};
  if (!plain(profile)) throw new Error('Invalid ' + label + ': expected a mapping.');
  for (const [key, value] of Object.entries(profile)) {
    const valid = UNIT_KEYS.has(key) ? Number.isFinite(value) && value >= 0 && value <= 1
      : key === 'absorption' ? Number.isFinite(value) && value > 0
      : key === 'transmissionColor' ? typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)
      // Vegetation response V03: an authored response class wins over the family default.
      : key === 'responseClass' ? ['broadleaf', 'needle', 'fern'].includes(value)
      : false;
    if (!valid) throw new Error('Invalid ' + label + '.' + key);
  }
  return { ...profile };
}

export function validateSpeciesOpticalProfiles(input) {
  if (input === undefined) return {};
  if (!plain(input)) throw new Error('Invalid foliageLighting.bySpecies: expected a mapping.');
  const result = Object.create(null);
  for (const [id, profile] of Object.entries(input)) {
    if (!/^[a-z][a-z0-9_-]{0,63}$/.test(id) || ['constructor', 'prototype'].includes(id) || !plain(profile)) {
      throw new Error('Invalid foliageLighting.bySpecies profile: ' + id);
    }
    result[id] = validateOpticalProfile(profile, 'foliageLighting.bySpecies.' + id);
  }
  return result;
}

export function resolveSpeciesOpticalProfile(input, species) {
  const profiles = validateSpeciesOpticalProfiles(input);
  // Shared prototypes use the same primary species as the existing crown/family resolver.
  const primary = String(Array.isArray(species) ? species[0] : species);
  return Object.hasOwn(profiles, primary) ? profiles[primary] : {};
}
