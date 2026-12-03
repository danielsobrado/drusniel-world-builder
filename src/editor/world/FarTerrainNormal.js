/** The original four-face normal, without per-vertex closures or temporary edge arrays. */
export function writeFarTerrainNormal(positions, heights, normals, rings, spokes, ring, spoke, index, edges) {
  const offset = index * 3;
  const px = positions[offset], py = heights[index], pz = positions[offset + 2];
  for (let i = 0; i < 4; i++) {
    const r = i === 1 ? Math.min(ring + 1, rings - 1) : i === 3 ? Math.max(ring - 1, 0) : ring;
    const sp = (spoke + (i === 0 ? 1 : i === 2 ? -1 : 0) + spokes) % spokes;
    const neighbor = r * spokes + sp, edgeOffset = i * 3;
    edges[edgeOffset] = positions[neighbor * 3] - px;
    edges[edgeOffset + 1] = heights[neighbor] - py;
    edges[edgeOffset + 2] = positions[neighbor * 3 + 2] - pz;
  }
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < 4; i++) {
    const a = i * 3, b = ((i + 1) % 4) * 3;
    const ax = edges[a], ay = edges[a + 1], az = edges[a + 2];
    const bx = edges[b], by = edges[b + 1], bz = edges[b + 2];
    const fx = ay * bz - az * by, fy = az * bx - ax * bz, fz = ax * by - ay * bx;
    const flip = fy < 0 ? -1 : 1;
    nx += fx * flip; ny += fy * flip; nz += fz * flip;
  }
  const length = Math.hypot(nx, ny, nz) || 1;
  normals[offset] = nx / length;
  normals[offset + 1] = ny / length;
  normals[offset + 2] = nz / length;
}
