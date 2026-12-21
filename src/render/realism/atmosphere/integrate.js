// P5 integration (06-atmosphere): componentwise single scattering plus the diffuse term
// along quadratic segments, evaluated at segment midpoints, from L = 0 and T = 1.
import { phaseMie, phaseRayleigh } from './medium.js';

const LOW_EXTINCTION = 1e-7;

/** (1 - e^{-σ ds}) / σ with the expm1 numerator; ds when σ is negligible. */
export function segmentIntegral(sigmaT, ds) {
  return sigmaT < LOW_EXTINCTION ? ds : -Math.expm1(-sigmaT * ds) / sigmaT;
}

/** One constant segment: L += T·J·I, T *= t. Mutates and returns the state. */
export function stepSegment(state, sigmaT, J, ds) {
  for (let c = 0; c < 3; c += 1) {
    state.L[c] += state.T[c] * J[c] * segmentIntegral(sigmaT[c], ds);
    state.T[c] *= Math.exp(-sigmaT[c] * ds);
  }
  return state;
}

/** Quadratic segment endpoints s_i = D·(i/n)². */
export function quadraticEndpoints(distance, n) {
  return Array.from({ length: n + 1 }, (_, i) => distance * (i / n) ** 2);
}

/**
 * Integrate along a ray from radius `radius` (local up frame, observer at (0, radius, 0)).
 * @param {object} medium createMedium(...)
 * @param {{ radius: number, d: number[], toSun: number[], distance: number, endpoints: number[],
 *   sunTransmittance: (r: number, sunCos: number) => number[],
 *   diffuse?: (h: number, sunCos: number) => number[], state?: { L: number[], T: number[] } }} ray
 */
export function integrateRay(medium, ray) {
  const { radius, d, toSun, endpoints, sunTransmittance, diffuse = null } = ray;
  const state = ray.state ?? { L: [0, 0, 0], T: [1, 1, 1] };
  const mu = Math.min(1, Math.max(-1, d[0] * toSun[0] + d[1] * toSun[1] + d[2] * toSun[2]));
  const pR = phaseRayleigh(mu);
  const pM = phaseMie(mu, medium.g);
  for (let i = 0; i + 1 < endpoints.length; i += 1) {
    const ds = endpoints[i + 1] - endpoints[i];
    if (ds <= 0) continue;
    const s = (endpoints[i] + endpoints[i + 1]) / 2;
    const p = [d[0] * s, radius + d[1] * s, d[2] * s];
    const r = Math.hypot(p[0], p[1], p[2]);
    const h = r - medium.params.R;
    const sunCos = (p[0] * toSun[0] + p[1] * toSun[1] + p[2] * toSun[2]) / r;
    const Tsun = sunTransmittance(r, sunCos);
    const [rR, rM] = medium.rho(h);
    const sigmaS = medium.sigmaS(h);
    const Lmulti = diffuse ? diffuse(h, sunCos) : [0, 0, 0];
    const J = [0, 1, 2].map(c => Tsun[c] * (medium.betaR[c] * rR * pR + medium.betaM * rM * pM) + sigmaS[c] * Lmulti[c]);
    stepSegment(state, medium.sigmaT(h), J, ds);
  }
  return state;
}

/** Transmittance only, for the table and the reference sun. */
export function integrateTransmittance(medium, radius, d, distance, segments) {
  const endpoints = quadraticEndpoints(distance, segments);
  const optical = [0, 0, 0];
  for (let i = 0; i + 1 < endpoints.length; i += 1) {
    const ds = endpoints[i + 1] - endpoints[i];
    const s = (endpoints[i] + endpoints[i + 1]) / 2;
    const h = Math.hypot(d[0] * s, radius + d[1] * s, d[2] * s) - medium.params.R;
    const sigmaT = medium.sigmaT(h);
    for (let c = 0; c < 3; c += 1) optical[c] += sigmaT[c] * ds;
  }
  return optical.map(o => Math.exp(-o));
}
