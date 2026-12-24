/**
 * Validated artist-tunable settlement visual quality profile
 * (`config/settlement-visual-quality.yaml`).
 *
 * Loaded from compiled YAML in `loadEditorConfig.js` and registered via
 * `registerSettlementVisualQualityConfig`. Consumers read the active profile
 * dynamically through `getSettlementVisualQualityConfig()` so YAML edits
 * immediately drive runtime lighting, materials, roads, and atmosphere.
 */

function assertObject(value, path) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Invalid settlement visual quality config: ${path} must be an object.`);
  }
  return value;
}

function assertRange(value, min, max, path) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`Invalid settlement visual quality config: ${path} must be in [${min}, ${max}], got ${value}.`);
  }
  return value;
}

/** Deterministic 64-bit hex fingerprint (dual 32-bit FNV-1a) of a resolved config object. */
export function computeSettlementVisualQualityHash(resolved) {
  const text = JSON.stringify(resolved);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export const DEFAULT_SETTLEMENT_VISUAL_QUALITY = Object.freeze({
  schemaVersion: 1,
  lighting: Object.freeze({
    urbanShadowIntensity: 0.82,
    urbanShadowMinBase: 0.25,
    roomSkyGain: 2.4,
    roomSunGain: 0.65,
    roomWindowGain: 1.45,
    roomNightGain: 0.58,
    roomNightBounce: 0.52,
    roomDayBounce: 0.9,
    lampFadeSeconds: 0.12,
    buildingFill: 3.2,
    buildingBounce: 3.6,
    groundShade: 2.4,
    pavingFill: 1.4,
    pavingBounce: 0.32,
    groundShadeOpacity: 0.50,
    spatialGroundBounce: Object.freeze({ enabled: false, earthTint: 0.65 }),
  }),
  materials: Object.freeze({
    jointDarkening: 0.74,
    pavingJointShade: 0.52,
    pavingNormalScale: 1.38,
    relief: Object.freeze({ stone: 1.42, wood: 1.28, mortar: 1.12, roof: 1.32 }),
    roughness: Object.freeze({ stone: 0.94, mortar: 1.00, wood: 0.74, roof: 0.68 }),
    archAo: Object.freeze({
      underEaveStrength: 0.36,
      wallFootStrength: 0.24,
      wallFootHeightMeters: 0.55,
      cavityStrength: 0.22,
    }),
  }),
  roads: Object.freeze({
    crownCenterLift: 0.022,
    crownGutterDip: -0.022,
    crownGutterShade: 0.88,
    junctionFadeStations: 2,
  }),
  atmosphere: Object.freeze({
    cloudDetailCells: 4,
    cloudDetailSwing: 0.14,
    cloudSelfShadow: 0.76,
    cloudBodyDetailShare: 0.28,
    dayStreetHazeOpacity: 0.011,
    duskStreetHazeOpacity: 0.055,
    streetHazeSpacingMeters: 24,
  }),
  districtLod: Object.freeze({ enabled: true, nearMetres: 360, farMetres: 440 }),
  prototypes: Object.freeze({ maxOutstandingBuilds: 4, maxPendingMeshMiB: 64, prewarmRadiusMetres: 240, prewarmScanBatch: 64, prewarmRequests: 12 }),
  postProcessing: Object.freeze({
    contactOcclusion: Object.freeze({
      enabled: true,
      resolutionScale: 0.5,
      samples: 8,
      radius: 0.5,
      thickness: 1.0,
      intensity: 0.65,
    }),
  }),
});

export function resolveSettlementVisualQualityConfig(source) {
  const root = assertObject(source, 'settlementVisualQuality');
  if (root.schemaVersion !== 1) {
    throw new Error('Invalid settlement visual quality config: schemaVersion must be 1.');
  }
  const lighting = assertObject(root.lighting, 'lighting');
  const spatialGroundBounce = assertObject(lighting.spatialGroundBounce ?? DEFAULT_SETTLEMENT_VISUAL_QUALITY.lighting.spatialGroundBounce, 'lighting.spatialGroundBounce');
  if (typeof spatialGroundBounce.enabled !== 'boolean') throw new Error('Invalid settlement visual quality config: lighting.spatialGroundBounce.enabled must be boolean.');
  const materials = assertObject(root.materials, 'materials');
  const relief = assertObject(materials.relief, 'materials.relief');
  const roughness = assertObject(materials.roughness, 'materials.roughness');
  const archAo = assertObject(materials.archAo, 'materials.archAo');
  const roads = assertObject(root.roads, 'roads');
  const atmosphere = assertObject(root.atmosphere, 'atmosphere');
  const districtLod = assertObject(root.districtLod ?? DEFAULT_SETTLEMENT_VISUAL_QUALITY.districtLod, 'districtLod');
  if (typeof districtLod.enabled !== 'boolean') throw new Error('Invalid settlement visual quality config: districtLod.enabled must be boolean.');
  const nearMetres = assertRange(districtLod.nearMetres, 250, 1500, 'districtLod.nearMetres');
  const farMetres = assertRange(districtLod.farMetres, nearMetres + 40, 2000, 'districtLod.farMetres');
  const prototypes = assertObject(root.prototypes ?? DEFAULT_SETTLEMENT_VISUAL_QUALITY.prototypes, 'prototypes');
  const postProcessing = root.postProcessing ? assertObject(root.postProcessing, 'postProcessing') : DEFAULT_SETTLEMENT_VISUAL_QUALITY.postProcessing;
  const contactOcclusion = assertObject(postProcessing.contactOcclusion ?? DEFAULT_SETTLEMENT_VISUAL_QUALITY.postProcessing.contactOcclusion, 'postProcessing.contactOcclusion');

  return Object.freeze({
    schemaVersion: 1,
    lighting: Object.freeze({
      urbanShadowIntensity: assertRange(lighting.urbanShadowIntensity, 0, 1, 'lighting.urbanShadowIntensity'),
      urbanShadowMinBase: assertRange(lighting.urbanShadowMinBase, 0, 1, 'lighting.urbanShadowMinBase'),
      roomSkyGain: assertRange(lighting.roomSkyGain ?? DEFAULT_SETTLEMENT_VISUAL_QUALITY.lighting.roomSkyGain, 0, 5, 'lighting.roomSkyGain'),
      roomSunGain: assertRange(lighting.roomSunGain ?? DEFAULT_SETTLEMENT_VISUAL_QUALITY.lighting.roomSunGain, 0, 2, 'lighting.roomSunGain'),
      roomWindowGain: assertRange(lighting.roomWindowGain ?? DEFAULT_SETTLEMENT_VISUAL_QUALITY.lighting.roomWindowGain, 0, 3, 'lighting.roomWindowGain'),
      roomNightGain: assertRange(lighting.roomNightGain ?? DEFAULT_SETTLEMENT_VISUAL_QUALITY.lighting.roomNightGain, 0, 1, 'lighting.roomNightGain'),
      roomNightBounce: assertRange(lighting.roomNightBounce ?? DEFAULT_SETTLEMENT_VISUAL_QUALITY.lighting.roomNightBounce, 0, 1, 'lighting.roomNightBounce'),
      roomDayBounce: assertRange(lighting.roomDayBounce ?? DEFAULT_SETTLEMENT_VISUAL_QUALITY.lighting.roomDayBounce, 0, 2, 'lighting.roomDayBounce'),
      lampFadeSeconds: assertRange(lighting.lampFadeSeconds ?? DEFAULT_SETTLEMENT_VISUAL_QUALITY.lighting.lampFadeSeconds, 0.01, 1, 'lighting.lampFadeSeconds'),
      buildingFill: assertRange(lighting.buildingFill, 0, 6, 'lighting.buildingFill'),
      buildingBounce: assertRange(lighting.buildingBounce, 0, 6, 'lighting.buildingBounce'),
      groundShade: assertRange(lighting.groundShade ?? DEFAULT_SETTLEMENT_VISUAL_QUALITY.lighting.groundShade, 0, 6, 'lighting.groundShade'),
      pavingFill: assertRange(lighting.pavingFill, 0, 3, 'lighting.pavingFill'),
      pavingBounce: assertRange(lighting.pavingBounce, 0, 3, 'lighting.pavingBounce'),
      groundShadeOpacity: assertRange(lighting.groundShadeOpacity, 0, 1, 'lighting.groundShadeOpacity'),
      spatialGroundBounce: Object.freeze({ enabled: spatialGroundBounce.enabled,
        earthTint: assertRange(spatialGroundBounce.earthTint, 0, 1, 'lighting.spatialGroundBounce.earthTint') }),
    }),
    materials: Object.freeze({
      jointDarkening: assertRange(materials.jointDarkening, 0.2, 1, 'materials.jointDarkening'),
      pavingJointShade: assertRange(materials.pavingJointShade, 0, 1, 'materials.pavingJointShade'),
      pavingNormalScale: assertRange(materials.pavingNormalScale, 0.2, 3, 'materials.pavingNormalScale'),
      relief: Object.freeze({
        stone: assertRange(relief.stone, 0.2, 3, 'materials.relief.stone'),
        wood: assertRange(relief.wood, 0.2, 3, 'materials.relief.wood'),
        mortar: assertRange(relief.mortar, 0.2, 3, 'materials.relief.mortar'),
        roof: assertRange(relief.roof, 0.2, 3, 'materials.relief.roof'),
      }),
      roughness: Object.freeze({
        stone: assertRange(roughness.stone, 0.2, 1, 'materials.roughness.stone'),
        mortar: assertRange(roughness.mortar, 0.2, 1, 'materials.roughness.mortar'),
        wood: assertRange(roughness.wood, 0.2, 1, 'materials.roughness.wood'),
        roof: assertRange(roughness.roof, 0.2, 1, 'materials.roughness.roof'),
      }),
      archAo: Object.freeze({
        underEaveStrength: assertRange(archAo.underEaveStrength, 0, 0.7, 'materials.archAo.underEaveStrength'),
        wallFootStrength: assertRange(archAo.wallFootStrength, 0, 0.7, 'materials.archAo.wallFootStrength'),
        wallFootHeightMeters: assertRange(archAo.wallFootHeightMeters, 0.1, 2, 'materials.archAo.wallFootHeightMeters'),
        cavityStrength: assertRange(archAo.cavityStrength ?? DEFAULT_SETTLEMENT_VISUAL_QUALITY.materials.archAo.cavityStrength, 0, 0.7, 'materials.archAo.cavityStrength'),
      }),
    }),
    roads: Object.freeze({
      crownCenterLift: assertRange(roads.crownCenterLift, 0, 0.03, 'roads.crownCenterLift'),
      crownGutterDip: assertRange(roads.crownGutterDip, -0.028, 0, 'roads.crownGutterDip'),
      crownGutterShade: assertRange(roads.crownGutterShade, 0.6, 1, 'roads.crownGutterShade'),
      junctionFadeStations: Math.round(assertRange(roads.junctionFadeStations, 1, 6, 'roads.junctionFadeStations')),
    }),
    atmosphere: Object.freeze({
      cloudDetailCells: assertRange(atmosphere.cloudDetailCells, 1, 16, 'atmosphere.cloudDetailCells'),
      cloudDetailSwing: assertRange(atmosphere.cloudDetailSwing, 0, 0.5, 'atmosphere.cloudDetailSwing'),
      cloudSelfShadow: assertRange(atmosphere.cloudSelfShadow, 0, 1, 'atmosphere.cloudSelfShadow'),
      cloudBodyDetailShare: assertRange(atmosphere.cloudBodyDetailShare, 0, 1, 'atmosphere.cloudBodyDetailShare'),
      dayStreetHazeOpacity: assertRange(atmosphere.dayStreetHazeOpacity, 0, 0.1, 'atmosphere.dayStreetHazeOpacity'),
      duskStreetHazeOpacity: assertRange(atmosphere.duskStreetHazeOpacity, 0, 0.2, 'atmosphere.duskStreetHazeOpacity'),
      streetHazeSpacingMeters: assertRange(atmosphere.streetHazeSpacingMeters, 8, 64, 'atmosphere.streetHazeSpacingMeters'),
    }),
    districtLod: Object.freeze({ enabled: districtLod.enabled, nearMetres, farMetres }),
    prototypes: Object.freeze({
      maxOutstandingBuilds: Math.round(assertRange(prototypes.maxOutstandingBuilds, 2, 8, 'prototypes.maxOutstandingBuilds')),
      maxPendingMeshMiB: assertRange(prototypes.maxPendingMeshMiB, 8, 256, 'prototypes.maxPendingMeshMiB'),
      prewarmRadiusMetres: assertRange(prototypes.prewarmRadiusMetres, 84, 1500, 'prototypes.prewarmRadiusMetres'),
      prewarmScanBatch: Math.round(assertRange(prototypes.prewarmScanBatch, 16, 256, 'prototypes.prewarmScanBatch')),
      prewarmRequests: Math.round(assertRange(prototypes.prewarmRequests, 1, 64, 'prototypes.prewarmRequests')),
    }),
    postProcessing: Object.freeze({
      contactOcclusion: Object.freeze({
        enabled: Boolean(contactOcclusion.enabled),
        resolutionScale: assertRange(contactOcclusion.resolutionScale, 0.25, 1, 'postProcessing.contactOcclusion.resolutionScale'),
        samples: Math.round(assertRange(contactOcclusion.samples, 2, 16, 'postProcessing.contactOcclusion.samples')),
        radius: assertRange(contactOcclusion.radius, 0.1, 2, 'postProcessing.contactOcclusion.radius'),
        thickness: assertRange(contactOcclusion.thickness, 0.1, 4, 'postProcessing.contactOcclusion.thickness'),
        intensity: assertRange(contactOcclusion.intensity, 0, 1, 'postProcessing.contactOcclusion.intensity'),
      }),
    }),
  });
}

let activeConfig = resolveSettlementVisualQualityConfig(DEFAULT_SETTLEMENT_VISUAL_QUALITY);
let activeHash = computeSettlementVisualQualityHash(activeConfig);

/** Registers the validated profile loaded from `config/settlement-visual-quality.yaml`. */
export function registerSettlementVisualQualityConfig(source) {
  activeConfig = resolveSettlementVisualQualityConfig(source);
  activeHash = computeSettlementVisualQualityHash(activeConfig);
  return { config: activeConfig, hash: activeHash };
}

/** Returns the active settlement visual quality profile. */
export function getSettlementVisualQualityConfig() {
  return activeConfig;
}

/** Returns the deterministic hex content hash of the active YAML profile. */
export function getSettlementVisualQualityHash() {
  return activeHash;
}
