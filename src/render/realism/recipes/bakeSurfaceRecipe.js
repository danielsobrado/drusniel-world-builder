// P1 recipe compiler (bakeSurfaceRecipe in the P0 integration map): one family variant
// → level-0 surface channels → full mips → two packed RGBA8 planes plus a sidecar with
// recipe and payload digests. Pure: the caller supplies decoded noise sources.
import { serializeCanonicalRecipe, sha256Hex } from '../../../cache/DerivedCacheKey.js';
import { sat } from '../realismMath.js';
import { createSignalEvaluator, familyHeightAndDefect } from './recipeSignals.js';
import { buildSurfaceMips, createSurfaceLevel, packSurfaceMips } from './surfaceMips.js';

export const SURFACE_BAKE_SCHEMA = 1;
const ALGORITHM = 'visual-surface-recipe/1';

function clamp(x, lo, hi) {
  return Math.min(hi, Math.max(lo, x));
}

/** Central-difference normal of a wrapped height grid, in tangent space (+Y tangents). */
export function heightNormal(H, side, i, j, repeatM, reliefMm) {
  const wrap = n => ((n % side) + side) % side;
  const s = repeatM / side;
  const scale = 0.001 * reliefMm / (2 * s);
  const du = (H[j * side + wrap(i + 1)] - H[j * side + wrap(i - 1)]) * scale;
  const dv = (H[wrap(j + 1) * side + i] - H[wrap(j - 1) * side + i]) * scale;
  const length = Math.hypot(du, dv, 1);
  return [-du / length, -dv / length, 1 / length];
}

/**
 * Level-0 channels of one variant at `side`² texel centres.
 * @param {object} table resolveRecipeTable result
 * @param {{ id: string, family: string, modelled: boolean }} variant
 * @param {Record<string, { red: Float64Array, side: number }>} sources
 */
export function computeSurfaceLevel0(table, variant, sources, side = table.side) {
  const family = table.families[variant.family];
  const { derived } = table;
  const evaluate = createSignalEvaluator(table, family, sources, { modelled: variant.modelled });
  const level = createSurfaceLevel(side);
  const z = new Float64Array(side * side);
  const p = new Float64Array(side * side);
  const q = new Float64Array(side * side);
  const f = new Float64Array(side * side);
  for (let j = 0; j < side; j += 1) {
    const v = (j + 0.5) / side;
    for (let i = 0; i < side; i += 1) {
      const values = evaluate((i + 0.5) / side, v);
      const o = j * side + i;
      const shaped = familyHeightAndDefect(family, values);
      level.H[o] = sat(shaped.h);
      z[o] = shaped.z;
      p[o] = values.p;
      q[o] = values.q;
      f[o] = values.f;
    }
  }
  const { H } = level;
  const wrap = n => ((n % side) + side) % side;
  const gw = derived.gainWeights;
  const rw = derived.roughnessWeights;
  for (let j = 0; j < side; j += 1) {
    for (let i = 0; i < side; i += 1) {
      const o = j * side + i;
      const [nx, ny, nz] = heightNormal(H, side, i, j, family.repeatM, family.reliefMm);
      level.nx[o] = nx;
      level.ny[o] = ny;
      level.nz[o] = nz;
      const mean4 = (H[j * side + wrap(i + 1)] + H[j * side + wrap(i - 1)] + H[wrap(j + 1) * side + i] + H[wrap(j - 1) * side + i]) / 4;
      const C = sat(derived.cavityGain * Math.max(0, mean4 - H[o]) + derived.cavityDefect * z[o]);
      level.C[o] = C;
      level.AO[o] = 1 - derived.aoStrength * C;
      level.gain[o] = clamp(1 + gw.p * (p[o] - 0.5) + gw.q * (q[o] - 0.5) + gw.z * z[o], derived.gainRange[0], derived.gainRange[1]);
      level.R[o] = clamp(family.roughness + rw.f * (f[o] - 0.5) + rw.cavity * C, derived.roughnessRange[0], derived.roughnessRange[1]);
      level.m[o] = family.metallicFraction;
    }
  }
  return level;
}

/** A constant height is a placeholder, never relief. */
export function hasRelief(level) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const h of level.H) {
    if (h < lo) lo = h;
    if (h > hi) hi = h;
  }
  return hi - lo >= 1 / 255;
}

/** Recipe identity: every output-affecting input, including only the sources this family reads. */
export function surfaceRecipeIdentity(table, variant, sources, side = table.side) {
  const family = table.families[variant.family];
  const sourceDigests = {};
  for (const name of family.signals) {
    const source = sources[table.signals[name].source];
    sourceDigests[table.signals[name].source] = { path: source?.path ?? null, sha256: source?.sha256 ?? null };
  }
  return {
    algorithm: ALGORITHM,
    schema: SURFACE_BAKE_SCHEMA,
    side,
    librarySeed: table.librarySeed,
    variant,
    family,
    signals: Object.fromEntries(family.signals.map(name => [name, table.signals[name]])),
    shaping: table.shaping,
    derived: table.derived,
    sourceDigests,
  };
}

/**
 * @returns {Promise<{ bytes: Uint8Array, sidecar: object }>}
 */
export async function bakeSurfaceRecipe(table, variant, sources, { side = table.side } = {}) {
  const family = table.families[variant.family];
  const level0 = computeSurfaceLevel0(table, variant, sources, side);
  const levels = buildSurfaceMips(level0);
  const bytes = packSurfaceMips(levels, table.derived.gainEncodeScale);
  const identity = surfaceRecipeIdentity(table, variant, sources, side);
  const sidecar = {
    schema: SURFACE_BAKE_SCHEMA,
    family: family.id,
    variant: variant.id,
    width: side,
    mipCount: levels.length,
    byteLength: bytes.byteLength,
    layout: 'A-mips-then-B-mips; A=[nx*.5+.5, ny*.5+.5, H, C], B=[gain/gainEncodeScale, R, m, AO]; linear RGBA8',
    gainEncodeScale: table.derived.gainEncodeScale,
    P: family.repeatM,
    D: family.reliefMm,
    porosity: family.porosityFraction,
    hasHeight: hasRelief(level0),
    sourceDigests: identity.sourceDigests,
    recipeDigest: await sha256Hex(serializeCanonicalRecipe(identity)),
    payloadDigest: await sha256Hex(bytes),
  };
  return { bytes, sidecar };
}
