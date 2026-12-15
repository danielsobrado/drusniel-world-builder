import { meadowShapeId } from './meadowGrassShapes.js';

/** Index is the stable form code carried in the existing growth uniform buffer. */
export const MEADOW_FORMS = Object.freeze({
  ribbon: 0, folded: 1, ridge: 2, strap: 3, reed: 4, rosette: 5, fern: 6, cushion: 7,
});

const DEFAULT = Object.freeze({
  kind: 'ribbon', segments: 5, fold: 0, wind: 1, recovery: 1, season: 0, bloom: 0,
});
const RANGE = {
  segments: [3, 6], fold: [0, 0.5], wind: [0, 1.5], recovery: [0.25, 2],
  season: [0, 1], bloom: [0, 0.3],
};

export function resolveMeadowForm(source, path) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw new Error(`${path} must be an object`);
  const result = { ...DEFAULT, ...source };
  if (!Object.hasOwn(MEADOW_FORMS, result.kind)) throw new Error(`${path}.kind is unknown`);
  for (const key of Object.keys(source)) {
    if (key === 'kind') continue;
    if (!Object.hasOwn(RANGE, key)) throw new Error(`${path}.${key} is unknown`);
    const [min, max] = RANGE[key];
    const value = result[key];
    if (!Number.isFinite(value) || value < min || value > max || (key === 'segments' && !Number.isInteger(value))) {
      throw new Error(`${path}.${key} must be in [${min}, ${max}]`);
    }
  }
  return Object.freeze(result);
}

export function meadowFormRow(profile, second = false) {
  const f = profile.form ?? DEFAULT;
  return second ? [f.wind, f.recovery, f.season, f.bloom] : [profile.areaStyle, MEADOW_FORMS[f.kind], f.fold, meadowShapeId(profile.shape)];
}
