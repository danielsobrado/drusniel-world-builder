import { float, smoothstep, vec3 } from 'three/tsl';
import { NOISE, locationNoise } from '../locationNoise.js';

/** How far the patches' edges are torn by smaller ones, by fringes and by the cups, and how sharp an edge is, in noise units. */
const TORN = 0.3, FRINGE = 0.1, CUPPED = 0.1, EDGE = 0.08;
/** Patches lie along the layers of the ice: longer than they are high. */
const LYING = vec3(0.75, 1.15, 0.75);

/**
 * Milky, clear and old dark ice side by side in great patches, which is what gives a wall of ice its large shapes.
 *
 * @param {Node} point world position
 * @param {{ size: number, milky: number, old: number }} [patches] metres across, and how much of the wall each takes (0..1)
 * @param {Node} high height of the melt cups: an edge runs along their rims
 */
export function icePatches(point, patches, high) {
  if (!patches) return { milky: float(0), old: float(0) };
  const at = point.mul(LYING).div(patches.size), torn = locationNoise(NOISE.patch, at.mul(4.3)).mul(TORN)
    .add(locationNoise(NOISE.fbm, at.mul(17)).mul(FRINGE)).add(high.sub(0.4).mul(CUPPED));
  const grown = (field, share) => smoothstep(-EDGE, EDGE, field.add(torn).add((share - 0.5) * 0.7));
  const milky = grown(locationNoise(NOISE.broad, at), patches.milky);
  return { milky, old: grown(locationNoise(NOISE.broad, at.mul(0.83).add(4.7)), patches.old).mul(milky.oneMinus()) };
}
