const MAX_BASE_SEGMENTS = 128;

/** Split every base cell into a triangle fan. Mid-edge vertices occur only on
 * interior edges: every exterior edge has exactly the original grid vertices.
 * Local plane coordinates and UVs agree with Three.js PlaneGeometry.
 */
export function buildRefinedOceanMesh(segments, worldSize) {
  if (!Number.isInteger(segments) || segments < 1 || segments > MAX_BASE_SEGMENTS
    || !Number.isFinite(worldSize) || worldSize <= 0) throw new RangeError('Invalid ocean mesh dimensions.');
  const fine = segments * 2, stride = fine + 1;
  const lookup = new Int32Array(stride * stride).fill(-1);
  const positions = [], uvs = [], indices = [];
  const vertex = (x, y) => {
    const key = y * stride + x;
    if (lookup[key] !== -1) return lookup[key];
    const index = positions.length / 3;
    lookup[key] = index;
    const u = x / fine, v = 1 - y / fine;
    positions.push((u - 0.5) * worldSize, (v - 0.5) * worldSize, 0);
    uvs.push(u, v);
    return index;
  };
  for (let y = 0; y < fine; y += 2) for (let x = 0; x < fine; x += 2) {
    const ring = [vertex(x, y)];
    if (x > 0) ring.push(vertex(x, y + 1));
    ring.push(vertex(x, y + 2));
    if (y + 2 < fine) ring.push(vertex(x + 1, y + 2));
    ring.push(vertex(x + 2, y + 2));
    if (x + 2 < fine) ring.push(vertex(x + 2, y + 1));
    ring.push(vertex(x + 2, y));
    if (y > 0) ring.push(vertex(x + 1, y));
    const center = vertex(x + 1, y + 1);
    for (let i = 0; i < ring.length; i++) indices.push(center, ring[i], ring[(i + 1) % ring.length]);
  }
  const normals = new Float32Array(positions.length);
  for (let i = 2; i < normals.length; i += 3) normals[i] = 1;
  return {
    positions: Float32Array.from(positions), uvs: Float32Array.from(uvs), normals,
    indices: positions.length / 3 <= 65536 ? Uint16Array.from(indices) : Uint32Array.from(indices),
  };
}
