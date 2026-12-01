import { resolveSpeciesOpticalProfile, validateOpticalProfile } from './speciesOpticalProfiles.js';
import { resolveCrownProfileKey } from './crownProfile.js';

const unit = (value, name) => {
  if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error(`Invalid tree surface setting: ${name} must be within [0, 1].`);
  return value;
};

/** Plain, serializable settings also travel with each baked prototype. */
export function resolveTreeFoliageSettings(trees = {}, species = 'broadleaf', opticalProfile = undefined) {
  const input = trees.foliageLighting ?? {};
  const family = String(Array.isArray(species) ? species[0] : species).startsWith('conifer') ? 'conifer' : 'broadleaf';
  const settings = {
    enabled: input.enabled === true, transmission: 0.78, thickness: 0.48,
    absorption: 1.65, transmissionColor: '#e8f1b8', normalBlend: 0.80,
    impostorNormalBlend: 0.72, wrapDiffuse: 0.54, rimGlow: 0.28,
    puffStrength: 0.15, rimRuffle: 0.24,
    occlusionStrength: 0.56, minimumVisibility: 0.38,
    wetStrength: 0.55, wetRoughness: 0.28, needleSpecular: 0,
    ...input, ...(input.species?.[family] ?? {}),
    ...resolveSpeciesOpticalProfile(input.bySpecies, species),
    ...validateOpticalProfile(opticalProfile),
  };
  delete settings.species;
  delete settings.bySpecies;
  settings.crownProfile = resolveCrownProfileKey(species, settings.crownProfile);
  for (const key of [
    'transmission', 'thickness', 'normalBlend', 'impostorNormalBlend',
    'wrapDiffuse', 'rimGlow', 'puffStrength', 'rimRuffle',
    'occlusionStrength', 'minimumVisibility', 'wetStrength',
    'wetRoughness', 'needleSpecular',
  ]) unit(settings[key], `foliageLighting.${key}`);
  if (!(settings.absorption > 0) || !Number.isFinite(settings.absorption)) throw new Error('Invalid tree foliage absorption.');
  if (!/^#[\da-f]{6}$/i.test(settings.transmissionColor)) throw new Error('Invalid tree foliage transmissionColor.');
  return settings;
}

export function resolveTreeBarkSettings(trees = {}) {
  const input = trees.barkSurface ?? {};
  const parallax = { enabled: false, near: 4, far: 14, scale: 0.025, steps: 8, shadowStrength: 0.2, ...input.parallax };
  const settings = { enabled: input.enabled === true, roughness: 0.9, wetRoughness: 0.32, wetStrength: 0.8, ...input, parallax };
  for (const key of ['roughness', 'wetRoughness', 'wetStrength']) unit(settings[key], `barkSurface.${key}`);
  unit(parallax.shadowStrength, 'barkSurface.parallax.shadowStrength');
  if (!(parallax.near >= 0 && parallax.far > parallax.near && parallax.scale > 0 && parallax.scale <= 0.1)
    || !Number.isInteger(parallax.steps) || parallax.steps < 4 || parallax.steps > 16) throw new Error('Invalid tree bark parallax settings.');
  return settings;
}

export function resolveCanopyBakeSettings(trees = {}) {
  const settings = { resolution: 16, density: 0.65, ...trees.canopyOcclusion };
  if (!Number.isInteger(settings.resolution) || settings.resolution < 4 || settings.resolution > 32
    || !Number.isFinite(settings.density) || settings.density < 0 || settings.density > 4) throw new Error('Invalid tree canopy occlusion bake settings.');
  return settings;
}
