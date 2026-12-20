// P2 table: validates `parameters.P2` against the P1 recipe table it samples.

function fail(path, message, value) {
  throw new Error(`config/visual-realism.yaml parameters.P2.${path}: ${message} (got ${JSON.stringify(value)})`);
}

function positive(value, path) {
  if (!(Number.isFinite(value) && value > 0)) fail(path, 'must be positive', value);
}

/**
 * @param {object} p2 validated `parameters.P2`
 * @param {object} recipes resolveRecipeTable result (P1)
 */
export function resolveSurfaceTable(p2, recipes) {
  if (!p2 || typeof p2 !== 'object') fail('(root)', 'is required', p2);
  if (typeof p2.library?.url !== 'string' || !p2.library.url.endsWith('/')) fail('library.url', 'must be a path ending in /', p2.library?.url);
  for (const key of ['largeM', 'smallM']) positive(p2.macro?.[key], `macro.${key}`);
  for (const key of ['largeGain', 'smallGain']) {
    if (!Number.isFinite(p2.macro[key])) fail(`macro.${key}`, 'must be finite', p2.macro[key]);
  }
  if (!Number.isInteger(p2.twoCopy?.frames) || p2.twoCopy.frames < 1) fail('twoCopy.frames', 'must be a positive integer', p2.twoCopy?.frames);
  if (!(p2.twoCopy.largeShare >= 0 && p2.twoCopy.largeShare <= 1)) fail('twoCopy.largeShare', 'must lie in [0, 1]', p2.twoCopy.largeShare);
  if (!Number.isFinite(p2.twoCopy.heightBias)) fail('twoCopy.heightBias', 'must be finite', p2.twoCopy.heightBias);
  if (!(p2.texturedWeight >= 0 && p2.texturedWeight <= 1)) fail('texturedWeight', 'must lie in [0, 1]', p2.texturedWeight);
  if (!Array.isArray(p2.footprint?.detailRange)) fail('footprint.detailRange', 'is required', p2.footprint?.detailRange);
  positive(p2.fineDetail?.frequency, 'fineDetail.frequency');
  const variants = new Map(recipes.variants.map(v => [v.id, v]));
  const townKit = {};
  for (const [material, variant] of Object.entries(p2.townKit ?? {})) {
    if (!variants.has(variant)) fail(`townKit.${material}`, 'names no baked variant', variant);
    townKit[material] = variant;
  }
  return Object.freeze({
    url: p2.library.url,
    macro: Object.freeze({ ...p2.macro }),
    twoCopy: Object.freeze({ ...p2.twoCopy }),
    texturedWeight: p2.texturedWeight,
    footprint: Object.freeze({ detailRange: Object.freeze([...p2.footprint.detailRange]) }),
    fineDetail: Object.freeze({ ...p2.fineDetail }),
    screenHeightRange: Object.freeze([...(p2.screenHeightRange ?? [24, 48])]),
    townKit: Object.freeze(townKit),
    /** Variants the town kit draws, in a stable order. */
    townKitVariants: Object.freeze([...new Set(Object.values(townKit))].sort()),
  });
}
