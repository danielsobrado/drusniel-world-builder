/**
 * Deterministic semantic architectural grammar for settlements
 * (`config/settlement-architecture-grammar.yaml`).
 *
 * Resolves semantic building traits (wealth tier, foundation style, wall
 * layering, roof form, entrance treatment, chimney style, maintenance) from
 * canonical settlement/district/trade inputs using an independent RNG stream.
 */

function assertObject(value, path) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Invalid architecture grammar config: ${path} must be an object.`);
  }
  return value;
}

function assertRange(value, min, max, path) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`Invalid architecture grammar config: ${path} must be in [${min}, ${max}], got ${value}.`);
  }
  return value;
}

const FOUNDATION_STYLES = ['flush', 'stone-plinth', 'terraced-cellar'];
const WALL_LAYERINGS = ['timber', 'stone-base-timber', 'plaster-timber', 'stone'];
const ROOF_FORMS = ['gable', 'shed', 'dormer-gable', 'hip', 'steep-gable'];
const ENTRANCE_TREATMENTS = ['awning-front', 'covered-porch', 'flush-door', 'stone-steps'];
const CHIMNEY_STYLES = ['forge-flue', 'double-hearth', 'stone-stack', 'none'];

function assertChoice(value, choices, path) {
  if (!choices.includes(value)) {
    throw new Error(`Invalid architecture grammar config: ${path} must be one of ${choices.join(', ')}.`);
  }
  return value;
}

export const DEFAULT_ARCHITECTURE_GRAMMAR = Object.freeze({
  schemaVersion: 1,
  wealthTiers: Object.freeze({
    poor: Object.freeze({ maintenance: 0.32, ivyMultiplier: 1.45, weedMultiplier: 1.5, foundationStyle: 'flush', wallLayering: 'timber', roofForms: Object.freeze(['gable', 'shed']) }),
    common: Object.freeze({ maintenance: 0.58, ivyMultiplier: 1.0, weedMultiplier: 1.0, foundationStyle: 'stone-plinth', wallLayering: 'stone-base-timber', roofForms: Object.freeze(['gable', 'dormer-gable']) }),
    prosperous: Object.freeze({ maintenance: 0.80, ivyMultiplier: 0.65, weedMultiplier: 0.55, foundationStyle: 'terraced-cellar', wallLayering: 'plaster-timber', roofForms: Object.freeze(['dormer-gable', 'hip', 'steep-gable']) }),
    noble: Object.freeze({ maintenance: 0.92, ivyMultiplier: 0.45, weedMultiplier: 0.30, foundationStyle: 'terraced-cellar', wallLayering: 'stone', roofForms: Object.freeze(['steep-gable', 'hip']) }),
  }),
  trades: Object.freeze({
    smithy: Object.freeze({ foundationStyle: 'stone-plinth', entranceTreatment: 'awning-front', chimneyStyle: 'forge-flue', maintenanceBias: -0.15 }),
    tavern: Object.freeze({ foundationStyle: 'terraced-cellar', entranceTreatment: 'covered-porch', chimneyStyle: 'double-hearth', maintenanceBias: 0.05 }),
    shop: Object.freeze({ foundationStyle: 'stone-plinth', entranceTreatment: 'awning-front', chimneyStyle: 'stone-stack', maintenanceBias: 0.08 }),
    bakery: Object.freeze({ foundationStyle: 'stone-plinth', entranceTreatment: 'awning-front', chimneyStyle: 'double-hearth', maintenanceBias: 0.02 }),
    warehouse: Object.freeze({ foundationStyle: 'stone-plinth', entranceTreatment: 'flush-door', chimneyStyle: 'none', maintenanceBias: -0.10 }),
    chapel: Object.freeze({ foundationStyle: 'terraced-cellar', entranceTreatment: 'stone-steps', chimneyStyle: 'none', maintenanceBias: 0.20 }),
    townhouse: Object.freeze({ foundationStyle: 'terraced-cellar', entranceTreatment: 'stone-steps', chimneyStyle: 'stone-stack', maintenanceBias: 0.12 }),
    house: Object.freeze({ foundationStyle: 'stone-plinth', entranceTreatment: 'flush-door', chimneyStyle: 'stone-stack', maintenanceBias: 0.0 }),
    farmhouse: Object.freeze({ foundationStyle: 'flush', entranceTreatment: 'flush-door', chimneyStyle: 'stone-stack', maintenanceBias: -0.08 }),
    barn: Object.freeze({ foundationStyle: 'flush', entranceTreatment: 'flush-door', chimneyStyle: 'none', maintenanceBias: -0.18 }),
  }),
});

export function resolveArchitectureGrammarConfig(source) {
  const root = assertObject(source, 'architectureGrammar');
  if (root.schemaVersion !== 1) {
    throw new Error('Invalid architecture grammar config: schemaVersion must be 1.');
  }
  const tiers = assertObject(root.wealthTiers, 'wealthTiers');
  const trades = assertObject(root.trades, 'trades');
  const resolvedTiers = {};
  for (const key of ['poor', 'common', 'prosperous', 'noble']) {
    const t = assertObject(tiers[key], `wealthTiers.${key}`);
    if (!Array.isArray(t.roofForms) || t.roofForms.length === 0) {
      throw new Error(`Invalid architecture grammar config: wealthTiers.${key}.roofForms must be non-empty.`);
    }
    resolvedTiers[key] = Object.freeze({
      maintenance: assertRange(t.maintenance, 0, 1, `wealthTiers.${key}.maintenance`),
      ivyMultiplier: assertRange(t.ivyMultiplier, 0, 3, `wealthTiers.${key}.ivyMultiplier`),
      weedMultiplier: assertRange(t.weedMultiplier, 0, 3, `wealthTiers.${key}.weedMultiplier`),
      foundationStyle: assertChoice(t.foundationStyle, FOUNDATION_STYLES, `wealthTiers.${key}.foundationStyle`),
      wallLayering: assertChoice(t.wallLayering, WALL_LAYERINGS, `wealthTiers.${key}.wallLayering`),
      roofForms: Object.freeze(t.roofForms.map((form) => assertChoice(form, ROOF_FORMS, `wealthTiers.${key}.roofForms`))),
    });
  }
  const resolvedTrades = {};
  for (const key of Object.keys(trades).sort()) {
    const value = trades[key];
    const tr = assertObject(value, `trades.${key}`);
    resolvedTrades[key] = Object.freeze({
      foundationStyle: tr.foundationStyle == null ? null : assertChoice(tr.foundationStyle, FOUNDATION_STYLES, `trades.${key}.foundationStyle`),
      entranceTreatment: assertChoice(tr.entranceTreatment, ENTRANCE_TREATMENTS, `trades.${key}.entranceTreatment`),
      chimneyStyle: assertChoice(tr.chimneyStyle, CHIMNEY_STYLES, `trades.${key}.chimneyStyle`),
      maintenanceBias: assertRange(tr.maintenanceBias, -0.5, 0.5, `trades.${key}.maintenanceBias`),
    });
  }
  if (!resolvedTrades.house) throw new Error('Invalid architecture grammar config: trades.house is required.');
  return Object.freeze({
    schemaVersion: 1,
    wealthTiers: Object.freeze(resolvedTiers),
    trades: Object.freeze(resolvedTrades),
  });
}

let activeGrammar = resolveArchitectureGrammarConfig(DEFAULT_ARCHITECTURE_GRAMMAR);

export function registerArchitectureGrammarConfig(source) {
  activeGrammar = resolveArchitectureGrammarConfig(source);
  return activeGrammar;
}

export function getArchitectureGrammarConfig() {
  return activeGrammar;
}

export function getArchitectureGrammarHash(config = activeGrammar) {
  const normalized = resolveArchitectureGrammarConfig(config);
  const text = JSON.stringify(normalized);
  let hash = 2166136261;
  for (const character of text) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** Classifies a building's wealth tier deterministically from kind, distance, and town rank. */
export function classifyWealthTier(building, profile) {
  if (building.kind === 'keep' || building.kind === 'hall' || building.kind === 'chapel') return 'noble';
  const radius = Math.max(1, profile?.radius ?? 60);
  const distRatio = Math.hypot(building.x, building.z) / radius;
  if (building.kind === 'townhouse' || (building.kind === 'tavern' && (profile?.rank ?? 1) >= 2)) {
    return distRatio < 0.45 ? 'prosperous' : 'common';
  }
  if (building.kind === 'farmhouse' || building.kind === 'barn' || distRatio > 0.85) return 'poor';
  if (distRatio < 0.35 && (profile?.rank ?? 1) >= 2) return 'prosperous';
  return 'common';
}

/**
 * Resolves the deterministic semantic architectural grammar record for one
 * settlement building.
 */
export function resolveBuildingGrammar(building, profile, random = () => 0.5, config = getArchitectureGrammarConfig()) {
  const wealthTier = classifyWealthTier(building, profile);
  const tier = config.wealthTiers[wealthTier] ?? config.wealthTiers.common;
  const override = config.trades[building.kind];
  const trade = override ?? config.trades.house;
  const roofIndex = Math.min(tier.roofForms.length - 1, Math.floor(random() * tier.roofForms.length));
  const maintenance = Math.max(0.05, Math.min(0.98, tier.maintenance + trade.maintenanceBias + (random() - 0.5) * 0.14));
  return Object.freeze({
    wealthTier,
    foundationStyle: override?.foundationStyle ?? tier.foundationStyle,
    wallLayering: tier.wallLayering,
    roofForm: tier.roofForms[roofIndex],
    entranceTreatment: trade.entranceTreatment,
    chimneyStyle: trade.chimneyStyle,
    maintenance: Number(maintenance.toFixed(3)),
    ivyMultiplier: tier.ivyMultiplier,
    weedMultiplier: tier.weedMultiplier,
  });
}
