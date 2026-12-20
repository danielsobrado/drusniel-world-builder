// P1 recipe table: validates `parameters.P1` of config/visual-realism.yaml beyond the
// generic checks of validateVisualRealismConfig, and derives the bake variants and the
// noise sources each one needs (docs/plans/visual-realism/02-material-recipes-2026-12-20.md).

/** Base noise signals N(name, a, b). */
export const RECIPE_SIGNALS = Object.freeze(['p', 'q', 'f', 'g', 'b', 'k', 'c', 't']);
/** Shaped signals built from the base signals. */
export const RECIPE_SHAPES = Object.freeze(['fracture', 'pore', 'vein', 'band', 'ring', 'weave', 'joint']);
const SHAPE_FIXED_INPUTS = Object.freeze({ fracture: ['k'], pore: ['f'], vein: ['b'], band: [], ring: [], weave: [], joint: [] });
const WARPED_SHAPES = Object.freeze({ band: 'bandWarp', ring: 'ringWarp' });
/** gain reads p and q, roughness reads f: every family needs them. */
const ALWAYS = Object.freeze(['p', 'q', 'f']);

function fail(path, message, value) {
  throw new Error(`config/visual-realism.yaml parameters.P1.${path}: ${message} (got ${JSON.stringify(value)})`);
}

function positiveInteger(value, path) {
  if (!Number.isInteger(value) || value <= 0) fail(path, 'must be a positive integer', value);
}

function inUnit(value, path) {
  if (!Number.isFinite(value) || value < 0 || value > 1) fail(path, 'must lie in [0, 1]', value);
}

function warpSignals(warp, path) {
  if (!warp || typeof warp !== 'object') fail(path, 'must be a mapping of signal weights', warp);
  for (const [name, weight] of Object.entries(warp)) {
    if (!RECIPE_SIGNALS.includes(name)) fail(`${path}.${name}`, 'unknown signal', weight);
    if (!Number.isFinite(weight)) fail(`${path}.${name}`, 'must be finite', weight);
  }
  return Object.keys(warp);
}

function shapeInputs(shape, shaping) {
  const warp = WARPED_SHAPES[shape];
  return warp ? Object.keys(shaping[warp]) : SHAPE_FIXED_INPUTS[shape];
}

function requiredSignals(family, shaping) {
  const needed = new Set(ALWAYS);
  const terms = [...Object.keys(family.height).filter(k => k !== 'base'), family.defect];
  for (const term of terms) {
    if (RECIPE_SIGNALS.includes(term)) needed.add(term);
    else for (const input of shapeInputs(term, shaping)) needed.add(input);
  }
  return RECIPE_SIGNALS.filter(s => needed.has(s));
}

function validateFamily(family, index, shaping) {
  const path = `families[${index}]`;
  if (typeof family.id !== 'string' || !family.id) fail(`${path}.id`, 'must be a non-empty string', family.id);
  if (!(family.repeatM > 0)) fail(`${path}.repeatM`, 'must be positive', family.repeatM);
  if (!(family.reliefMm > 0)) fail(`${path}.reliefMm`, 'must be positive', family.reliefMm);
  inUnit(family.roughness, `${path}.roughness`);
  inUnit(family.metallicFraction, `${path}.metallicFraction`);
  inUnit(family.porosityFraction, `${path}.porosityFraction`);
  if (!family.height || !Number.isFinite(family.height.base)) fail(`${path}.height.base`, 'must be finite', family.height?.base);
  for (const [term, weight] of Object.entries(family.height)) {
    if (term === 'base') continue;
    if (!RECIPE_SIGNALS.includes(term) && !RECIPE_SHAPES.includes(term)) fail(`${path}.height.${term}`, 'unknown signal', weight);
    if (!Number.isFinite(weight)) fail(`${path}.height.${term}`, 'must be finite', weight);
  }
  if (!RECIPE_SIGNALS.includes(family.defect) && !RECIPE_SHAPES.includes(family.defect)) fail(`${path}.defect`, 'unknown signal', family.defect);
  for (const key of ['defectInverted', 'modelled']) {
    if (key in family && typeof family[key] !== 'boolean') fail(`${path}.${key}`, 'must be a boolean', family[key]);
  }
  return Object.freeze({
    ...family,
    defectInverted: family.defectInverted === true,
    modelled: family.modelled === true,
    signals: Object.freeze(requiredSignals(family, shaping)),
  });
}

/** @param {object} p1 validated `parameters.P1` */
export function resolveRecipeTable(p1) {
  if (!p1 || typeof p1 !== 'object') fail('(root)', 'is required', p1);
  const { bake, signals, shaping, derived, families, aliases = {} } = p1;
  positiveInteger(bake?.textureSide, 'bake.textureSide');
  if (typeof bake.noiseLibrary !== 'string') fail('bake.noiseLibrary', 'must be a path', bake.noiseLibrary);
  for (const name of RECIPE_SIGNALS) {
    const row = signals?.[name];
    if (!row || typeof row.source !== 'string') fail(`signals.${name}.source`, 'must name a noise directory', row?.source);
    // Integer scales keep every signal periodic over the unit repeat.
    if (!Array.isArray(row.scale) || row.scale.length !== 2) fail(`signals.${name}.scale`, 'must be [a, b]', row.scale);
    row.scale.forEach((s, i) => positiveInteger(s, `signals.${name}.scale[${i}]`));
    if ('invert' in row && typeof row.invert !== 'boolean') fail(`signals.${name}.invert`, 'must be a boolean', row.invert);
  }
  for (const key of ['bandCycles', 'ringCycles', 'weaveCycles', 'stoneColumns', 'stoneRows', 'endGrainCycles']) {
    positiveInteger(shaping?.[key], `shaping.${key}`);
  }
  // The half-stone stagger repeats only over an even number of rows.
  if (shaping.stoneRows % 2 !== 0) fail('shaping.stoneRows', 'must be even for a periodic stagger', shaping.stoneRows);
  for (const key of ['bandWarp', 'ringWarp', 'endGrainWarp']) warpSignals(shaping[key], `shaping.${key}`);
  inUnit(shaping.endGrainCosine, 'shaping.endGrainCosine');
  if (!(derived?.gainEncodeScale > 0)) fail('derived.gainEncodeScale', 'must be positive', derived?.gainEncodeScale);
  if (!(derived.gainRange[1] <= derived.gainEncodeScale)) fail('derived.gainRange', 'must fit under gainEncodeScale', derived.gainRange);
  if (!Array.isArray(families) || families.length === 0) fail('families', 'must list at least one family', families);
  const rows = families.map((family, i) => validateFamily(family, i, shaping));
  const byId = Object.freeze(Object.fromEntries(rows.map(row => [row.id, row])));
  for (const [alias, target] of Object.entries(aliases)) {
    if (!byId[target]) fail(`aliases.${alias}`, 'names no family', target);
    if (byId[alias]) fail(`aliases.${alias}`, 'shadows a family of the same name', target);
  }
  const variants = rows.flatMap(row => [
    Object.freeze({ id: row.id, family: row.id, modelled: false }),
    ...(row.modelled ? [Object.freeze({ id: `${row.id}.modelled`, family: row.id, modelled: true })] : []),
  ]);
  return Object.freeze({
    side: bake.textureSide,
    librarySeed: bake.librarySeed ?? 1,
    noiseLibrary: bake.noiseLibrary,
    attribution: bake.attribution ?? null,
    maskChannels: Object.freeze([...(bake.maskChannels ?? [])]),
    signals,
    shaping,
    derived,
    families: byId,
    variants: Object.freeze(variants),
    aliases: Object.freeze({ ...aliases }),
  });
}
