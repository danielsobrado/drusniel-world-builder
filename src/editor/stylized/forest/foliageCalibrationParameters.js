/**
 * Foliage calibration that the QA multipliers (FoliageVisualParameters.js) cannot
 * express: absolute production values, configured from
 * `stylizedSurface.trees.foliageCalibration`. Pure data; the uniforms live in
 * foliageCalibration.js. Baselines reproduce the look before the 2026-12-01
 * foliage lighting review (docs/foliage-lighting-2026-12-01.md).
 */
export const FOLIAGE_CALIBRATION_RANGES = Object.freeze({
  /** Gain on leaf luminance before it picks a point on the canopy grade's ramp. */
  canopyExposure: Object.freeze({ min: 0.25, max: 8, baseline: 3.2 }),
  /** Upper edge of the ramp's smoothstep: higher keeps more highlight separation. */
  canopyCurve: Object.freeze({ min: 0.3, max: 2, baseline: 0.82 }),
  /** Share of each texel's own hue kept at the ramp's value (0 = two-colour ramp). */
  canopyPigment: Object.freeze({ min: 0, max: 1, baseline: 0 }),
  /** Strength of a textured crown's base-to-top tone (cool deep base, warm lit top); 1 is the original swing. */
  crownHeightGrade: Object.freeze({ min: 0, max: 3, baseline: 1 }),
  /** Share of the cool interior albedo grade; the same visibility also drives AO and fill. */
  crownCoreGrade: Object.freeze({ min: 0, max: 1, baseline: 1 }),
  /** Shrubs' share of the crown tone (cool interior and base, warm lit top), times each species' weight; 0 is the pre-2026-12-04 look. */
  shrubVolumeGrade: Object.freeze({ min: 0, max: 2, baseline: 0 }),
  /** Direct sun a fully occluded foliage texel keeps (crowns and understory). */
  interiorSunFloor: Object.freeze({ min: 0, max: 1, baseline: 0.56 }),
  /** Share of blocked sun a foliage receiver still gets through the leaves shading it. */
  leafShadowTransmittance: Object.freeze({ min: 0, max: 0.5, baseline: 0 }),
  /** Under canopy, share of crown gaps that let the sun through as sunflecks (0 = flat τ). */
  leafSunFleck: Object.freeze({ min: 0, max: 1, baseline: 0 }),
  /** Sunfleck frequency in cycles per metre: lower draws wider crown-gap patches. */
  leafSunFleckScale: Object.freeze({ min: 0.2, max: 4, baseline: 1.6 }),
  /** Sunfleck cutoff on the gap noise (0..1): lower lets more of the floor into flecks; 0.69 is about a tenth. */
  leafSunFleckThreshold: Object.freeze({ min: 0.4, max: 0.9, baseline: 0.69 }),
  /** Under canopy and outside a fleck, the crown shadow's depth over the global shadow intensity (1 = as cast). */
  leafShadeDepth: Object.freeze({ min: 1, max: 2.2, baseline: 1 }),
  /** Under canopy, metres the crown shadow's lookup wanders by leaf-scale noise: its rim breaks into leaves (0 = PCF's round edge). */
  leafShadowEdge: Object.freeze({ min: 0, max: 0.6, baseline: 0 }),
  /** Shared gain on sun scattered through leaves (crowns, shrubs, understory): two-sided foliage. */
  leafTransmission: Object.freeze({ min: 0, max: 1, baseline: 0.28 }),
  /** Sky fill leaves take (crowns and understory alike, so they stand in one light); lifts shaded faces. */
  leafSkyFill: Object.freeze({ min: 0, max: 2, baseline: 0.88 }),
});

export const FOLIAGE_CALIBRATION_KEYS = Object.freeze(Object.keys(FOLIAGE_CALIBRATION_RANGES));

/** Keys frozen into impostor atlases (graded albedo): a change needs a rebake. */
export const FOLIAGE_CALIBRATION_BAKED_KEYS = Object.freeze(['canopyExposure', 'canopyCurve', 'canopyPigment', 'crownHeightGrade', 'crownCoreGrade']);

export const BASELINE_FOLIAGE_CALIBRATION = Object.freeze(Object.fromEntries(
  FOLIAGE_CALIBRATION_KEYS.map(key => [key, FOLIAGE_CALIBRATION_RANGES[key].baseline]),
));

/** Validates a full or partial calibration; unknown keys and out-of-range values throw. */
export function validateFoliageCalibration(values, label = 'foliageCalibration') {
  if (values === undefined || values === null) return {};
  if (typeof values !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(values))) throw new Error(`Invalid ${label}: expected an object.`);
  const result = {};
  for (const [key, value] of Object.entries(values)) {
    const range = FOLIAGE_CALIBRATION_RANGES[key];
    if (!Object.hasOwn(FOLIAGE_CALIBRATION_RANGES, key)) throw new Error(`Invalid ${label}: unknown key ${key}.`);
    if (!Number.isFinite(value) || value < range.min || value > range.max) {
      throw new Error(`Invalid ${label}.${key}: must be within [${range.min}, ${range.max}].`);
    }
    result[key] = value;
  }
  return result;
}

/** @param {object | undefined} source `stylizedSurface.trees.foliageCalibration` */
export function resolveFoliageCalibration(source) {
  return Object.freeze({ ...BASELINE_FOLIAGE_CALIBRATION, ...validateFoliageCalibration(source) });
}

/** Lab parameters: calibration keys (absolute) apart from the visual multipliers. */
export function splitFoliageCalibration(values) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('Invalid foliage visual override.');
  const calibration = Object.create(null), rest = Object.create(null);
  for (const [key, value] of Object.entries(values)) {
    (Object.hasOwn(FOLIAGE_CALIBRATION_RANGES, key) ? calibration : rest)[key] = value;
  }
  return { calibration: validateFoliageCalibration(calibration, 'foliage calibration override'), rest };
}
