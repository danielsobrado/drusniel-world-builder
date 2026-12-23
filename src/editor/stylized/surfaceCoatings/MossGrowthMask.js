import { float, mix, smoothstep } from 'three/tsl';

/**
 * Where moss grows, given how well it could (`potential`, 0..1: biome, material
 * and orientation) and a stable organic `field`. Potential moves the threshold
 * the field must clear, so a damp, mossy stone grows larger patches and a dry
 * one smaller ones — each fully moss — instead of one translucent green film.
 * Zero potential grows nothing, whatever the field.
 *
 * @param {object} options
 * @param {import('three/tsl').Node} options.field patch field, in the units of the thresholds
 * @param {import('three/tsl').Node} options.potential 0..1
 * @param {number} options.sparse threshold at no potential
 * @param {number} options.dense threshold at full potential
 * @param {number|import('three/tsl').Node} options.edge half-width of the soft rim
 */
export function mossGrowth({ field, potential, sparse, dense, edge }) {
  const p = float(potential).clamp(0, 1);
  const threshold = mix(float(sparse), float(dense), p);
  return smoothstep(threshold.sub(edge), threshold.add(edge), field).mul(smoothstep(0, 0.04, p));
}

/** Half-width of one grain's own edge: at range the grain averages out and leaves a smooth fade. */
const GRAIN_SOFT = 0.22;
/** Density at which even the barest grain is half covered: past it a patch closes up. */
const GRAIN_CLOSED = 0.55;
/** How dense moss is where it only just holds, against the heart of its patch. */
const THIN = 0.6;

/**
 * Moss that thins out: `mossGrowth` with a wide rim (`edge` is a node here, so it can
 * differ per tree), dithered by `grain` (0..1, low where moss holds on longest) into
 * separate tufts, and laid no denser than `body` even in the heart of a patch.
 */
export function gradedMossGrowth({ grain, body, ...growth }) {
  const density = mossGrowth(growth);
  const held = mix(float(GRAIN_SOFT), float(GRAIN_CLOSED), float(grain).clamp(0, 1));
  const tufts = smoothstep(held.sub(GRAIN_SOFT), held.add(GRAIN_SOFT), density);
  return tufts.mul(mix(float(THIN), float(1), density)).mul(body);
}
