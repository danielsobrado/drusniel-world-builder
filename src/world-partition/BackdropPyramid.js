import { MinHeightPyramid } from '../render/visibility/TerrainHorizonOcclusion.js';

// Rasterize the lower bound of every polar quad over its entire bounding rectangle.
// Overlap can only lower a cell. Incomplete cells and the central hole stay unoccluded.
// A vista draws each vertex between `y - lift` near the camera and `y` far off (VistaMaterial). The
// map must hold wherever the camera goes, so it takes the lower of the two: a lift can be negative.
export function backdropPyramid({ positions, lifts = null, spokes, x, z, inner, outer, originX, originZ,
  size, spacing, margin }) {
  const values = new Float32Array(size * size).fill(Infinity);
  const lowest = v => positions[v + 1] - (lifts ? Math.max(0, lifts[v / 3]) : 0);
  for (let i = 0; i < positions.length / 3 - spokes; i++) {
    const a = i * 3, b = (i % spokes === spokes - 1 ? i - spokes + 1 : i + 1) * 3;
    const c = a + spokes * 3, d = b + spokes * 3;
    const lo = k => Math.min(positions[a+k], positions[b+k], positions[c+k], positions[d+k]);
    const hi = k => Math.max(positions[a+k], positions[b+k], positions[c+k], positions[d+k]);
    const left = Math.max(0, Math.floor((lo(0) + x - originX) / spacing));
    const right = Math.min(size - 1, Math.ceil((hi(0) + x - originX) / spacing));
    const top = Math.max(0, Math.floor((lo(2) + z - originZ) / spacing));
    const bottom = Math.min(size - 1, Math.ceil((hi(2) + z - originZ) / spacing));
    const floor = Math.min(lowest(a), lowest(b), lowest(c), lowest(d)) - margin;
    for (let j = top; j <= bottom; j++) for (let k = left; k <= right; k++) {
      const index = j * size + k;
      values[index] = Math.min(floor, values[index]);
    }
  }
  const pad = spacing * Math.SQRT2;
  const limit = outer * Math.cos(Math.PI / spokes) - pad;
  for (let i = 0; i < values.length; i++) {
    const radius = Math.hypot(originX + (i % size) * spacing - x, originZ + Math.floor(i / size) * spacing - z);
    if (!Number.isFinite(values[i]) || radius < inner + pad || radius > limit) values[i] = -Infinity;
  }
  return new MinHeightPyramid(values, size, size, originX, originZ, spacing);
}
