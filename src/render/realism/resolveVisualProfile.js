// P0 profile resolver (docs/plans/visual-realism/01-contracts-2026-12-20.md):
// validated YAML + device capabilities + runtime overrides → one frozen profile with
// the reason for every reduction. Never guesses from an adapter name.
import { digestCanonical } from './realismHash.js';
import { VISUAL_FEATURES, VISUAL_TIERS } from './validateVisualRealismConfig.js';

/** Features that need filterable half-float tables (P5 LUTs). */
const HALF_FLOAT_FEATURES = Object.freeze(['atmosphere']);
const HIGH_QUALITY = new Set(['high', 'ultra']);

function lowerTier(a, b) {
  return VISUAL_TIERS[Math.max(VISUAL_TIERS.indexOf(a), VISUAL_TIERS.indexOf(b))];
}

/** The tier the device and quality setting allow under `profile: auto`. */
function capabilityTier(capabilities, reasons) {
  if (capabilities.backend !== 'webgpu') {
    reasons.push(`profile:fallback-backend-${capabilities.backend ?? 'unknown'}`);
    return 'fallback';
  }
  if (capabilities.qaProfile === 'desktop' || HIGH_QUALITY.has(capabilities.quality)) return 'desktop';
  reasons.push(`profile:reduced-quality-${capabilities.quality ?? 'unknown'}`);
  return 'reduced';
}

function offProfile(config, reasons) {
  const features = Object.freeze(Object.fromEntries(VISUAL_FEATURES.map(f => [f, false])));
  const body = { enabled: false, tier: 'off', features, limits: null };
  return Object.freeze({ ...body, digest: digestCanonical(body), schemaVersion: config.schemaVersion, reasons: Object.freeze(reasons) });
}

/**
 * @param {object} config result of validateVisualRealismConfig
 * @param {{ backend: string, quality?: string|null, qaProfile?: string|null, halfFloatFilterable?: boolean }} capabilities
 * @param {{ disabled?: boolean, profile?: string|null, off?: readonly string[], mobile?: boolean }} [overrides]
 */
export function resolveVisualProfile(config, capabilities, overrides = {}) {
  const reasons = [];
  if (!config.enabled) return offProfile(config, ['all:config-disabled']);
  if (overrides.disabled) return offProfile(config, ['all:override-disabled']);

  let tier = capabilityTier(capabilities, reasons);
  if (config.profile !== 'auto') {
    if (VISUAL_TIERS.indexOf(config.profile) < VISUAL_TIERS.indexOf(tier)) reasons.push(`profile:config-${config.profile}-above-capability`);
    tier = lowerTier(tier, config.profile);
  }
  if (overrides.mobile && tier === 'desktop') {
    tier = 'reduced';
    reasons.push('profile:reduced-mobile');
  }
  if (overrides.profile) {
    if (!VISUAL_TIERS.includes(overrides.profile)) reasons.push(`profile:override-unknown-${overrides.profile}`);
    else if (VISUAL_TIERS.indexOf(overrides.profile) < VISUAL_TIERS.indexOf(tier)) reasons.push(`profile:override-${overrides.profile}-ignored-raise`);
    else if (overrides.profile !== tier) {
      tier = overrides.profile;
      reasons.push(`profile:override-${tier}`);
    }
  }

  const features = {};
  for (const feature of VISUAL_FEATURES) {
    features[feature] = config.features[feature];
    if (!features[feature]) reasons.push(`${feature}:config-off`);
  }
  for (const name of overrides.off ?? []) {
    if (!(name in features)) reasons.push(`override:unknown-feature-${name}`);
    else if (features[name]) {
      features[name] = false;
      reasons.push(`${name}:override-off`);
    }
  }
  if (capabilities.halfFloatFilterable !== true) {
    for (const feature of HALF_FLOAT_FEATURES) {
      if (features[feature]) {
        features[feature] = false;
        reasons.push(`${feature}:half-float-filtering-unproven`);
      }
    }
  }

  const body = {
    enabled: VISUAL_FEATURES.some(f => features[f]),
    tier,
    features: Object.freeze(features),
    limits: config.limits[tier],
  };
  return Object.freeze({ ...body, digest: digestCanonical(body), schemaVersion: config.schemaVersion, reasons: Object.freeze(reasons) });
}

/**
 * Capabilities from inspectRendererCapabilities plus the existing quality tier.
 * Filterable half-float is a core guarantee of both backends Three r187 creates
 * (WebGPU rgba16float, WebGL2 RGBA16F); an unknown backend has no proof.
 */
export function describeVisualCapabilities(rendererCapabilities, { quality = null, qaProfile = null } = {}) {
  const backend = rendererCapabilities?.backend ?? 'unknown';
  return Object.freeze({
    backend,
    quality,
    qaProfile,
    halfFloatFilterable: backend === 'webgpu' || backend === 'webgl',
  });
}
