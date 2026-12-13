import { oceanGeometryEdgeWeight } from './OceanMeshPolicy.js';
import { morphOceanVertex } from './OceanMeshMorph.js';

const RING = Object.freeze([[0, 0], [0, 0.5], [0, 1], [0.5, 1], [1, 1], [1, 0.5], [1, 0], [0.5, 0]]);
const CENTER = [0.5, 0.5];

/** Exact interpolation of an interior triangle fan. Boundary cells have
 * identically zero short-wave height, even when their midpoint is omitted.
 */
export function sampleRefinedOceanHeight(u, v, segments, vertexHeight, weight = 1) {
  if (!Number.isFinite(u) || !Number.isFinite(v) || u < 0 || u > 1 || v < 0 || v > 1
    || !Number.isInteger(segments) || segments < 4) return 0;
  if (weight <= 0 || oceanGeometryEdgeWeight(u, v, segments) === 0) return 0;
  const x = u * segments, y = v * segments;
  const i = Math.floor(x), j = Math.floor(y);
  const morph = point => morphOceanVertex(point[0], point[1], 1, weight);
  const center = morph(CENTER);
  const a = x - i - center[0], b = y - j - center[1];
  for (let k = 0; k < RING.length; k++) {
    const first = morph(RING[k]), second = morph(RING[(k + 1) % RING.length]);
    const ax = first[0] - center[0], ay = first[1] - center[1];
    const bx = second[0] - center[0], by = second[1] - center[1];
    const determinant = ax * by - ay * bx;
    if (Math.abs(determinant) < Number.EPSILON) continue;
    const w1 = (a * by - b * bx) / determinant, w2 = (ax * b - ay * a) / determinant;
    const w0 = 1 - w1 - w2;
    if (Math.min(w0, w1, w2) < -1e-10) continue;
    const at = point => vertexHeight((i + point[0]) / segments, (j + point[1]) / segments);
    return (w0 > 0 ? w0 * at(center) : 0) + (w1 > 0 ? w1 * at(first) : 0) + (w2 > 0 ? w2 * at(second) : 0);
  }
  return 0;
}

/** Bilinear exposure as stored in the published RGBA8 appearance field. */
export function sampleOceanContactExposure(pixels, segments, u, v) {
  const size = segments + 1, x = u * segments, y = v * segments;
  const i = Math.floor(x), j = Math.floor(y);
  const a = x - i, b = y - j;
  const at = (col, row) => pixels[4 * (Math.min(row, segments) * size + Math.min(col, segments)) + 3] / 255;
  return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b)
    + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
}
