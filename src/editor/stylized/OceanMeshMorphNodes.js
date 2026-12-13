import { floor, mix, round } from 'three/tsl';

/** Same collapse as morphOceanVertex; original coarse vertices never move. */
export function oceanMorphUvNode(original, segments, weight) {
  const fine = round(original.mul(2 * segments));
  const coarse = floor(fine.mul(0.5)).div(segments);
  return mix(coarse, original, weight);
}
