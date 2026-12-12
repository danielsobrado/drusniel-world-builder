import { displacementJacobian } from './OceanDisplacementReference.js';

const MAX_ITERATIONS = 12;
const RESIDUAL_METERS = 1e-4;
const MIN_JACOBIAN = 0.05;
const MAX_STEP_METERS = 8;

/**
 * Newton inversion of x = u + chop D(u). The sampler returns displacement
 * (dx,dz), its gradient (xx,xz,zx,zz) and height at material coordinates.
 * Work in bounded local coordinates; a folded or unresolved surface fails
 * explicitly rather than returning an unrelated water height.
 */
export function invertOceanSurface({ x, z, sample, chop = 1 }) {
  if (![x, z, chop].every(Number.isFinite) || chop < 0 || typeof sample !== 'function') {
    throw new TypeError('ocean surface inverse: invalid query.');
  }
  let u = x, v = z;
  for (let iteration = 0; iteration <= MAX_ITERATIONS; iteration++) {
    const field = sample(u, v);
    const { dx, dz, xx, xz, zx = xz, zz, height } = field ?? {};
    if (![dx, dz, xx, xz, zx, zz, height].every(Number.isFinite)) return null;
    const jacobian = displacementJacobian({ xx, xz, zx, zz }, chop);
    if (!Number.isFinite(jacobian) || jacobian < MIN_JACOBIAN
      || 1 + chop * xx <= 0 || 1 + chop * zz <= 0) return null;
    const rx = u + chop * dx - x, rz = v + chop * dz - z;
    const error = Math.hypot(rx, rz);
    if (error <= RESIDUAL_METERS) return { x: u, z: v, height, jacobian, error };
    if (iteration === MAX_ITERATIONS) break;
    const du = ((1 + chop * zz) * rx - chop * xz * rz) / jacobian;
    const dv = ((1 + chop * xx) * rz - chop * zx * rx) / jacobian;
    const scale = Math.min(1, MAX_STEP_METERS / Math.max(Math.hypot(du, dv), RESIDUAL_METERS));
    u -= scale * du;
    v -= scale * dv;
  }
  return null;
}
