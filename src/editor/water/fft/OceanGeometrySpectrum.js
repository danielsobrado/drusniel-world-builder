import { LIMITS, TAU } from './OceanFftConstants.js';
import { packedSlopeSpectrum } from './OceanFourierReference.js';
import { assertFftSize, assertInRange, signedIndex } from './OceanSpectrum.js';

// Cycles per mesh interval: retain four samples per wavelength and reject Nyquist.
export const OCEAN_GEOMETRY_BAND = Object.freeze({ full: 0.25, stop: 0.5 });
export const OCEAN_GEOMETRY_QA_SPACING_METERS = 1;
export const OCEAN_GEOMETRY_FIELD = Object.freeze({ HEIGHT: 'geometryHeight', SLOPE: 'geometrySlope' });

/** Null disables supplemental GPU fields; spacing is fixed for the allocation's lifetime. */
export function resolveOceanGeometrySpacing(spacingMeters = null) {
  if (spacingMeters === null) return null;
  if (!Number.isFinite(spacingMeters) || spacingMeters <= 0) throw new RangeError('ocean geometry: invalid mesh spacing.');
  return spacingMeters;
}

export function oceanGeometryBandWeight(waveNumber, spacingMeters) {
  if (!Number.isFinite(waveNumber) || waveNumber < 0 || !Number.isFinite(spacingMeters) || spacingMeters <= 0) {
    throw new RangeError('ocean geometry: invalid wave number or mesh spacing.');
  }
  const cycles = waveNumber * spacingMeters / TAU;
  const t = Math.max(0, Math.min(1, (cycles - OCEAN_GEOMETRY_BAND.full)
    / (OCEAN_GEOMETRY_BAND.stop - OCEAN_GEOMETRY_BAND.full)));
  return 1 - t * t * (3 - 2 * t);
}

/** Reference-only band partition. Height and its packed gradient share the same transfer function. */
export function oceanGeometrySpectrum(spectrum, size, tileSizeMeters, spacingMeters, field) {
  assertFftSize(size);
  assertInRange(tileSizeMeters, 'tileSizeMeters', LIMITS.tileSizeMeters);
  if (spectrum.length !== 2 * size * size) throw new RangeError('ocean geometry: expected 2·N² samples.');
  if (!Object.values(OCEAN_GEOMETRY_FIELD).includes(field)) throw new RangeError('ocean geometry: unknown field.');
  oceanGeometryBandWeight(0, spacingMeters);
  const filtered = new Float64Array(spectrum.length);
  for (let q = 0; q < size; q++) {
    for (let p = 0; p < size; p++) {
      if ((p === 0 && q === 0) || p === size / 2 || q === size / 2) continue;
      const k = TAU / tileSizeMeters * Math.hypot(signedIndex(p, size), signedIndex(q, size));
      const gain = oceanGeometryBandWeight(k, spacingMeters);
      const i = 2 * (q * size + p);
      filtered[i] = spectrum[i] * gain;
      filtered[i + 1] = spectrum[i + 1] * gain;
    }
  }
  return field === OCEAN_GEOMETRY_FIELD.SLOPE ? packedSlopeSpectrum(filtered, size, tileSizeMeters) : filtered;
}
