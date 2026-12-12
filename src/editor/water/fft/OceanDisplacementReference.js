import { LIMITS, TAU } from './OceanFftConstants.js';
import { assertFftSize, assertInRange, signedIndex } from './OceanSpectrum.js';

export const DISPLACEMENT_FIELD = Object.freeze({
  DISPLACEMENT: 'displacement', GRADIENT_DIAGONAL: 'gradientDiagonal', GRADIENT_CROSS: 'gradientCross',
});

/**
 * Reference transforms for D = IFFT(i k/|k| H). The positive i convention
 * compresses the horizontal surface at a cosine crest. The gradient fields
 * are dDx/dx + i dDz/dz, and dDx/dz (equal to dDz/dx).
 */
export function oceanDisplacementSpectrum(spectrum, size, tileSizeMeters, field) {
  assertFftSize(size);
  assertInRange(tileSizeMeters, 'tileSizeMeters', LIMITS.tileSizeMeters);
  if (spectrum.length !== 2 * size * size) throw new RangeError('ocean displacement: expected 2·N² samples.');
  if (!Object.values(DISPLACEMENT_FIELD).includes(field)) throw new RangeError('ocean displacement: unknown field.');
  const result = new Float64Array(spectrum.length);
  const dk = TAU / tileSizeMeters;
  for (let q = 0; q < size; q++) {
    if (q === size / 2) continue;
    const kz = signedIndex(q, size) * dk;
    for (let p = 0; p < size; p++) {
      if (p === size / 2) continue;
      const kx = signedIndex(p, size) * dk, k = Math.hypot(kx, kz);
      if (k === 0) continue;
      const i = 2 * (q * size + p), re = spectrum[i], im = spectrum[i + 1];
      const ux = kx / k, uz = kz / k;
      if (field === DISPLACEMENT_FIELD.DISPLACEMENT) {
        result[i] = -ux * im - uz * re;
        result[i + 1] = ux * re - uz * im;
      } else if (field === DISPLACEMENT_FIELD.GRADIENT_DIAGONAL) {
        const xx = -kx * ux, zz = -kz * uz;
        result[i] = xx * re - zz * im;
        result[i + 1] = xx * im + zz * re;
      } else {
        const xz = -kx * uz;
        result[i] = xz * re;
        result[i + 1] = xz * im;
      }
    }
  }
  return result;
}

/** Determinant of the horizontal material-to-world map, with dimensionless chop. */
export function displacementJacobian({ xx, xz, zx = xz, zz }, chop = 1) {
  return (1 + chop * xx) * (1 + chop * zz) - chop * chop * xz * zx;
}
