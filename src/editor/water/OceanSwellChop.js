export const OCEAN_SWELL_CHOP_DEFAULTS = Object.freeze({
  horizontalChop: 0,
  horizontalMaxMeters: 1.5,
  horizontalMaxGradient: 0.35,
});

const MAX_ITERATIONS = 16;
const RESIDUAL_METERS = 1e-4;

/** Bound the displacement amplitude and the norm of its spatial derivative. */
export function effectiveOceanSwellChop(modes, amplitudes, settings) {
  if (settings.horizontalChop === 0) return 0;
  let amplitude = 0, gradient = 0;
  for (let i = 0; i < modes.length; i++) {
    const a = Math.abs(amplitudes[i]);
    amplitude += a;
    gradient += a * modes[i].waveNumber;
  }
  return Math.min(settings.horizontalChop,
    amplitude > 0 ? settings.horizontalMaxMeters / amplitude : Infinity,
    gradient > 0 ? settings.horizontalMaxGradient / gradient : Infinity);
}

/** Fixed-point inverse of a bounded horizontal displacement field.
 * The sampler owns geographic attenuation, so it is reevaluated at the
 * material point rather than treating the shoreline as a constant.
 */
export function invertSwellChop(x, z, sample) {
  let u = x, v = z;
  for (let iteration = 0; iteration <= MAX_ITERATIONS; iteration++) {
    const field = sample(u, v);
    if (!field || !Number.isFinite(field.dx) || !Number.isFinite(field.dz)) return null;
    const rx = u + field.dx - x, rz = v + field.dz - z;
    if (Math.hypot(rx, rz) <= RESIDUAL_METERS) return { x: u, z: v, geography: field.geography };
    u -= rx;
    v -= rz;
  }
  return null;
}
