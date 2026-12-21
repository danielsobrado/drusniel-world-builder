// P5 table coordinates (06-atmosphere): relative azimuth, square-root elevation, aerial
// depth, the hardware half-texel mapping and the day/night blend. Sun azimuth is a
// lookup rotation, never a rebuild.

/** acos(dot(viewXZ, sunXZ))/π; zero for a zenith (degenerate) view or sun. */
export function relativeAzimuthCoordinate(view, toSunXZ) {
  const vl = Math.hypot(view[0], view[2]);
  const sl = Math.hypot(toSunXZ[0], toSunXZ[1]);
  if (vl < 1e-9 || sl < 1e-9) return 0;
  const c = (view[0] * toSunXZ[0] + view[2] * toSunXZ[1]) / (vl * sl);
  return Math.acos(Math.min(1, Math.max(-1, c))) / Math.PI;
}

/** .5 + .5·sign(y)·sqrt(|y|) for the view's vertical component. */
export function elevationCoordinate(y) {
  return 0.5 + 0.5 * Math.sign(y) * Math.sqrt(Math.abs(y));
}

/** Inverse: y = sign(2v-1)·(2v-1)². */
export function elevationFromCoordinate(v) {
  const s = 2 * v - 1;
  return Math.sign(s) * s * s;
}

/** z = sqrt(sat(distance / reach)). */
export function aerialDepthCoordinate(distanceKm, reachKm) {
  return Math.sqrt(Math.min(1, Math.max(0, distanceKm / reachKm)));
}

/** Normalized endpoint coordinate → hardware texture coordinate: (.5 + u(n-1))/n. */
export function endpointToTexture(u, n) {
  return (0.5 + u * (n - 1)) / n;
}

/** Night–day weight S(-6, 2, sunElevationDegrees); below -6° no new sky work. */
export function dayWeight(sunElevationDegrees, [a, b] = [-6, 2]) {
  const t = Math.min(1, Math.max(0, (sunElevationDegrees - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Final radiance: surface·T + sun·L, the direct sun RGB applied once; alpha scales the scatter. */
export function composeAerial(surface, sunRGB, aerial, alpha = 1) {
  return surface.map((c, i) => c * aerial.T[i] + alpha * sunRGB[i] * aerial.L[i]);
}
