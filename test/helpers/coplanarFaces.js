/**
 * Faces that look the same way in one plane and lie over each other: the depth test cannot order them, so they flicker.
 * Parts are `{ name, positions, indices, colors }` with one RGB a vertex, or no colours.
 */

const CELL = 0.5;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function trianglesOf(parts, keep) {
  const triangles = [];
  for (const { name, positions, indices, colors } of parts) {
    for (let corner = 0; corner < (indices?.length ?? positions.length / 3); corner += 3) {
      const vertices = [0, 1, 2].map((offset) => indices ? indices[corner + offset] : corner + offset);
      const points = vertices.map((vertex) => Array.from(positions.subarray(vertex * 3, vertex * 3 + 3)));
      const normal = cross(sub(points[1], points[0]), sub(points[2], points[0])), length = Math.hypot(...normal);
      if (length < 1e-7) continue;
      const triangle = { name, points, normal: normal.map((value) => value / length), look: colors ? Array.from(colors.subarray(vertices[0] * 3, vertices[0] * 3 + 3), (value) => value.toFixed(2)).join() : '' };
      if (keep(triangle)) triangles.push(triangle);
    }
  }
  return triangles;
}

/** What `clip`, a triangle about `normal`, leaves of the polygon `points`. */
function overlap(points, clip, normal) {
  let polygon = points;
  for (let edge = 0; edge < 3; edge += 1) {
    const from = clip[edge], inward = cross(normal, sub(clip[(edge + 1) % 3], from));
    const side = polygon.map((point) => dot(inward, sub(point, from)));
    polygon = polygon.flatMap((point, index) => {
      const next = (index + 1) % polygon.length, kept = side[index] >= 0 ? [point] : [];
      if ((side[index] >= 0) === (side[next] >= 0)) return kept;
      const share = side[index] / (side[index] - side[next]);
      return [...kept, point.map((value, axis) => value + (polygon[next][axis] - value) * share)];
    });
  }
  return polygon;
}

function areaOf(polygon) {
  const sum = [0, 0, 0];
  for (let index = 1; index + 1 < polygon.length; index += 1) {
    cross(sub(polygon[index], polygon[0]), sub(polygon[index + 1], polygon[0])).forEach((value, axis) => { sum[axis] += value; });
  }
  return Math.hypot(...sum) / 2;
}

/**
 * @param {object[]} parts the geometry as it is drawn together
 * @param {{ gap?: number, area?: number, keep?: Function }} [options] the gap in metres still taken as one plane, the
 *   least overlap in square metres, and which triangles `{ name, points, normal }` count
 * @returns {{ names: string, normal: number[], at: number[], area: number }[]} overlaps of faces that do not look alike
 */
export function coplanarFaces(parts, { gap = 5e-4, area = 4e-4, keep = () => true } = {}) {
  const triangles = trianglesOf(parts, keep), cells = new Map(), found = [];
  triangles.forEach((triangle, index) => {
    const [low, high] = [Math.min, Math.max].map((pick, side) => [0, 1, 2].map((axis) => Math.floor((pick(...triangle.points.map((point) => point[axis])) + (side ? gap : -gap)) / CELL)));
    const near = new Set();
    for (let x = low[0]; x <= high[0]; x += 1) for (let y = low[1]; y <= high[1]; y += 1) for (let z = low[2]; z <= high[2]; z += 1) {
      const key = `${x},${y},${z}`;
      for (const other of cells.get(key) ?? []) near.add(other);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(index);
    }
    for (const other of near) {
      const { name, points, normal, look } = triangles[other];
      if ((name === triangle.name && look === triangle.look) || dot(normal, triangle.normal) < 0.9995) continue;
      const shared = overlap(triangle.points, points, normal);
      if (shared.length < 3 || areaOf(shared) < area) continue;
      const at = [0, 1, 2].map((axis) => shared.reduce((sum, point) => sum + point[axis], 0) / shared.length);
      if (Math.abs(dot(normal, sub(at, points[0]))) > gap) continue;
      found.push({ normal: normal.map((value) => Number(value.toFixed(2))), names: [name, triangle.name].sort().join(' / '), at: at.map((value) => Number(value.toFixed(3))), area: areaOf(shared) });
    }
  });
  return found;
}
