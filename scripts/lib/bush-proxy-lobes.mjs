/**
 * Fits a shrub proxy's five ellipsoid lobes to where the near shrub's leaf cards are:
 * area-weighted k-means on triangle centroids, each lobe sized by its cluster's spread.
 * Output tuples match the shrub family lobes (flora/shrubFamilyProfiles.js) ([x, y, z, sx, sy, sz, rx, ry, rz]) in a space
 * centred on the shrub's bounds and divided by its largest extent; the runtime fits the
 * merged lobes to the shrub's bounds, as it does for the hand-made profiles.
 */
export const LOBE_COUNT = 5;
/** Barycentric samples per triangle for its visible-coverage estimate (centroid, corners' midpoints, inner thirds). */
const COVERAGE_SAMPLES = [[1 / 3, 1 / 3], [0.5, 0], [0, 0.5], [0.5, 0.5], [2 / 3, 1 / 6], [1 / 6, 2 / 3], [1 / 6, 1 / 6]];
const ITERATIONS = 40;
/** A filled ball of radius r has a per-axis spread of r / sqrt(5); an icosahedron lobe sits a little inside r. */
const SPREAD_TO_RADIUS = 2.2;
/** No lobe thinner than this share of the shrub: a needle lobe vanishes under the cutout. */
const MIN_RADIUS = 0.1;
const MAX_RADIUS = 0.6;

const round = (value) => Math.round(value * 1000) / 1000;

/**
 * triangles: flat [ax, ay, az, bx, by, bz, cx, cy, cz, ...] in the shrub's own space.
 * coverage: optional 0..1 per triangle, the share of it the leaf cutout keeps visible;
 * a card that is mostly transparent atlas then pulls its lobe far less than its area.
 * The bounds stay those of every triangle: the runtime fits the lobes to them.
 */
export function fitBushProxyLobes(triangles, count = LOBE_COUNT, coverage = null) {
  const triangleCount = Math.floor(triangles.length / 9);
  if (triangleCount < count) throw new Error(`Need at least ${count} triangles to fit proxy lobes.`);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < triangleCount * 9; i += 1) {
    min[i % 3] = Math.min(min[i % 3], triangles[i]);
    max[i % 3] = Math.max(max[i % 3], triangles[i]);
  }
  const center = min.map((value, axis) => (value + max[axis]) / 2);
  const extent = Math.max(...max.map((value, axis) => value - min[axis]), 1e-6);
  const points = [];
  const weights = [];
  for (let t = 0; t < triangleCount; t += 1) {
    const o = t * 9;
    const corner = (c) => [0, 1, 2].map((axis) => (triangles[o + c * 3 + axis] - center[axis]) / extent);
    const [a, b, c] = [corner(0), corner(1), corner(2)];
    const u = [0, 1, 2].map((axis) => b[axis] - a[axis]);
    const v = [0, 1, 2].map((axis) => c[axis] - a[axis]);
    const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
    const weight = area * (coverage ? coverage[t] : 1);
    if (!(weight > 0)) continue;
    points.push([0, 1, 2].map((axis) => (a[axis] + b[axis] + c[axis]) / 3));
    weights.push(weight);
  }
  if (points.length < count) throw new Error('Too few visible, non-degenerate triangles to fit proxy lobes.');
  const distance2 = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
  // Deterministic seeding: the point farthest from the weighted mean, then the heaviest far point.
  const total = weights.reduce((sum, w) => sum + w, 0);
  const mean = [0, 1, 2].map((axis) => points.reduce((sum, p, i) => sum + p[axis] * weights[i], 0) / total);
  const argmax = (score) => points.reduce((best, p, i) => (score(p, i) > score(points[best], best) ? i : best), 0);
  const centers = [points[argmax((p) => distance2(p, mean))].slice()];
  while (centers.length < count) {
    centers.push(points[argmax((p, i) => weights[i] * Math.min(...centers.map((q) => distance2(p, q))))].slice());
  }
  const owner = new Int32Array(points.length);
  for (let iteration = 0; iteration < ITERATIONS; iteration += 1) {
    points.forEach((p, i) => {
      owner[i] = centers.reduce((best, q, k) => (distance2(p, q) < distance2(p, centers[best]) ? k : best), 0);
    });
    centers.forEach((q, k) => {
      let w = 0;
      const sum = [0, 0, 0];
      points.forEach((p, i) => {
        if (owner[i] !== k) return;
        w += weights[i];
        for (let axis = 0; axis < 3; axis += 1) sum[axis] += p[axis] * weights[i];
      });
      if (w > 0) for (let axis = 0; axis < 3; axis += 1) q[axis] = sum[axis] / w;
    });
  }
  return centers.map((q, k) => {
    let w = 0;
    const spread = [0, 0, 0];
    points.forEach((p, i) => {
      if (owner[i] !== k) return;
      w += weights[i];
      for (let axis = 0; axis < 3; axis += 1) spread[axis] += (p[axis] - q[axis]) ** 2 * weights[i];
    });
    const radius = spread.map((s) => Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, SPREAD_TO_RADIUS * Math.sqrt(w > 0 ? s / w : 0))));
    return [...q.map(round), ...radius.map(round), 0, 0, 0];
  }).sort((a, b) => a[1] - b[1] || a[0] - b[0] || a[2] - b[2]);
}

/**
 * Share of each triangle the alpha cutout keeps, from its UVs over the atlas alpha:
 * uvs flat [au, av, bu, bv, cu, cv, ...] per triangle (glTF space, v down), alpha a
 * `{ data, width, height }` single-channel byte image, cutoff in 0..1. UVs wrap.
 */
export function triangleCoverage(uvs, alpha, cutoff) {
  const count = Math.floor(uvs.length / 6);
  const coverage = new Float32Array(count);
  const threshold = cutoff * 255;
  const wrap = (value) => value - Math.floor(value);
  for (let t = 0; t < count; t += 1) {
    const o = t * 6;
    let kept = 0;
    for (const [s, r] of COVERAGE_SAMPLES) {
      const u = uvs[o] + (uvs[o + 2] - uvs[o]) * s + (uvs[o + 4] - uvs[o]) * r;
      const v = uvs[o + 1] + (uvs[o + 3] - uvs[o + 1]) * s + (uvs[o + 5] - uvs[o + 1]) * r;
      const x = Math.min(alpha.width - 1, Math.floor(wrap(u) * alpha.width));
      const y = Math.min(alpha.height - 1, Math.floor(wrap(v) * alpha.height));
      if (alpha.data[y * alpha.width + x] >= threshold) kept += 1;
    }
    coverage[t] = kept / COVERAGE_SAMPLES.length;
  }
  return coverage;
}
