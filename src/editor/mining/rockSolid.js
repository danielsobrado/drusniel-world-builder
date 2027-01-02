import { Matrix3, Vector3 } from 'three/webgpu';

/** Corners closer than this, in metres, are one. */
const WELD = 1e-3;

/**
 * The mesh of a rock in metres round the place where it stands, without doubled corners: what breaking needs, where
 * drawing keeps a corner for every face.
 *
 * @param {import('./RockTargets.js').RockTarget} target
 * @returns {{ positions: Float32Array, normals: Float32Array, colors: Float32Array, indices: Uint16Array }}
 */
export function rockMesh({ geometry, matrix, at, tint }) {
  const { position, normal, color } = geometry.attributes;
  const turn = new Matrix3().getNormalMatrix(matrix), corner = new Vector3();
  const known = new Map(), names = new Uint32Array(position.count);
  const positions = [], normals = [], colors = [];
  for (let vertex = 0; vertex < position.count; vertex += 1) {
    corner.fromBufferAttribute(position, vertex).applyMatrix4(matrix).sub(at);
    const key = `${Math.round(corner.x / WELD)}:${Math.round(corner.y / WELD)}:${Math.round(corner.z / WELD)}`;
    let name = known.get(key);
    if (name === undefined) {
      known.set(key, name = positions.length / 3);
      positions.push(corner.x, corner.y, corner.z);
      normals.push(0, 0, 0);
      colors.push(tint.r * (color?.getX(vertex) ?? 1), tint.g * (color?.getY(vertex) ?? 1), tint.b * (color?.getZ(vertex) ?? 1));
    }
    names[vertex] = name;
    corner.fromBufferAttribute(normal, vertex).applyMatrix3(turn).normalize();
    normals[name * 3] += corner.x; normals[name * 3 + 1] += corner.y; normals[name * 3 + 2] += corner.z;
  }
  for (let name = 0; name < normals.length; name += 3) {
    const length = Math.hypot(normals[name], normals[name + 1], normals[name + 2]) || 1;
    for (let axis = 0; axis < 3; axis += 1) normals[name + axis] /= length;
  }
  const corners = geometry.index?.array ?? names.map((_, vertex) => vertex), indices = [];
  for (let first = 0; first + 2 < corners.length; first += 3) {
    const [a, b, c] = [names[corners[first]], names[corners[first + 1]], names[corners[first + 2]]];
    if (a !== b && b !== c && c !== a) indices.push(a, b, c);
  }
  return { positions: Float32Array.from(positions), normals: Float32Array.from(normals), colors: Float32Array.from(colors), indices: Uint16Array.from(indices) };
}
