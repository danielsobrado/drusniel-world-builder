// P1 recipe signals: wrapped bilinear noise lookups and the shaped patterns of
// 02-material-recipes (fracture, pore, vein, band, ring, weave, staggered joints, end grain).
// float64 throughout; the bake rounds once at output.
import { positiveMod, sat, smoothRamp } from '../realismMath.js';
import { realismHash } from '../realismHash.js';

const TAU = 2 * Math.PI;

/**
 * Wrapped bilinear red at texture coordinate (x, y), sampling around x*side-.5.
 * @param {{ red: Float64Array, side: number }} source
 */
export function sampleWrapped(source, x, y) {
  const { red, side } = source;
  const fx = x * side - 0.5;
  const fy = y * side - 0.5;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const x0 = positiveMod(ix, side);
  const x1 = positiveMod(ix + 1, side);
  const y0 = positiveMod(iy, side) * side;
  const y1 = positiveMod(iy + 1, side) * side;
  const top = red[y0 + x0] + (red[y0 + x1] - red[y0 + x0]) * tx;
  const bottom = red[y1 + x0] + (red[y1 + x1] - red[y1 + x0]) * tx;
  return top + (bottom - top) * ty;
}

function fract(x) {
  return x - Math.floor(x);
}

function warpPhase(warp, values) {
  let phase = 0;
  for (const name in warp) phase += warp[name] * values[name];
  return phase;
}

/** End-grain rings in a cap's bounded local [0,1] frame. */
export function endGrainRing(uLocal, vLocal, values, shaping) {
  const radius = Math.hypot(uLocal - 0.5, vLocal - 0.5);
  return 0.5 + 0.5 * Math.cos(TAU * (shaping.endGrainCycles * radius + warpPhase(shaping.endGrainWarp, values)));
}

/** A face shows end grain when its geometric normal runs along the grain. */
export function usesEndGrain(grainAxis, ng, shaping) {
  const dot = grainAxis[0] * ng[0] + grainAxis[1] * ng[1] + grainAxis[2] * ng[2];
  return Math.abs(dot) > shaping.endGrainCosine;
}

/** Staggered running-bond joint mask: 1 on a joint, 0 inside a stone, board or tile. */
export function jointMask(u, v, shaping) {
  const row = Math.floor(shaping.stoneRows * v);
  const a = fract(shaping.stoneColumns * u + 0.5 * row);
  const d = fract(shaping.stoneRows * v);
  return 1 - smoothRamp(shaping.jointRange[0], shaping.jointRange[1], Math.min(a, 1 - a, d, 1 - d));
}

/** Per-signal UV offsets from the P0 hash, keyed by recipe and noise purpose. */
export function signalOffsets(table, familyId) {
  const offsets = {};
  for (const name of Object.keys(table.signals)) {
    const purpose = table.signals[name].source;
    offsets[name] = [
      realismHash(table.librarySeed, familyId, familyId, purpose, 0),
      realismHash(table.librarySeed, familyId, familyId, purpose, 1),
    ];
  }
  return offsets;
}

/**
 * Build an evaluator of every signal a family needs at (u, v).
 * @param {object} table resolveRecipeTable result
 * @param {object} family table.families row
 * @param {Record<string, { red: Float64Array, side: number }>} sources keyed by directory name
 * @param {{ modelled?: boolean }} [options] modelled elements carry no joints
 */
export function createSignalEvaluator(table, family, sources, { modelled = false } = {}) {
  const offsets = signalOffsets(table, family.id);
  const lookups = family.signals.map((name) => {
    const row = table.signals[name];
    const source = sources[row.source];
    if (!source) throw new Error(`recipe ${family.id}: noise source ${row.source} is missing`);
    return [name, source, row.scale[0], row.scale[1], offsets[name][0], offsets[name][1], row.invert === true];
  });
  const { shaping } = table;
  const values = {};
  return function evaluate(u, v) {
    for (let i = 0; i < lookups.length; i += 1) {
      const [name, source, a, b, ru, rv, invert] = lookups[i];
      const x = sampleWrapped(source, a * u + ru, b * v + rv);
      values[name] = invert ? 1 - x : x;
    }
    if (values.k !== undefined) values.fracture = smoothRamp(shaping.fractureRange[0], shaping.fractureRange[1], values.k);
    if (values.f !== undefined) values.pore = smoothRamp(shaping.poreRange[0], shaping.poreRange[1], values.f);
    if (values.b !== undefined) values.vein = smoothRamp(shaping.veinRange[0], shaping.veinRange[1], values.b);
    values.band = 0.5 + 0.5 * Math.cos(TAU * (shaping.bandCycles * v + warpPhase(shaping.bandWarp, values)));
    values.ring = 0.5 + 0.5 * Math.cos(TAU * (shaping.ringCycles * v + warpPhase(shaping.ringWarp, values)));
    values.weave = 0.5 + 0.25 * Math.cos(TAU * shaping.weaveCycles * u) + 0.25 * Math.cos(TAU * shaping.weaveCycles * v);
    values.joint = modelled ? 0 : jointMask(u, v, shaping);
    return values;
  };
}

/** Raw height h and defect mask z of a family from evaluated signals. */
export function familyHeightAndDefect(family, values) {
  let h = family.height.base;
  for (const term in family.height) if (term !== 'base') h += family.height[term] * values[term];
  const raw = values[family.defect];
  return { h, z: sat(family.defectInverted ? 1 - raw : raw) };
}
