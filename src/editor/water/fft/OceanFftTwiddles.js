import { TAU } from './OceanFftConstants.js';
import { assertFftSize } from './OceanSpectrum.js';

/** One positive-sign root table for all axes, stages, fields and cascades. */
export function createOceanFftTwiddles(size) {
  assertFftSize(size);
  const roots = new Float32Array(2 * size);
  for (let i = 0; i < size; i++) {
    const angle = TAU * i / size;
    roots[2 * i] = Math.cos(angle);
    roots[2 * i + 1] = Math.sin(angle);
  }
  return roots;
}
