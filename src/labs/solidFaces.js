import { frame } from '../config/FrameArchitecture.js';

const solid = new Set(['stone', 'mortar', 'roof', 'wood']);

function vertexKey(positions, i) {
  return `${Math.round(positions[i] * 1000)},${Math.round(positions[i + 1] * 1000)},${Math.round(positions[i + 2] * 1000)}`;
}

function edgeKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/** Metres of a corner off a triangle's plane. */
const planeDistance = (positions, { verts: [a], nx, ny, nz }, i) => nx * (positions[i] - positions[a])
  + ny * (positions[i + 1] - positions[a + 1]) + nz * (positions[i + 2] - positions[a + 2]);

/**
 * Keep large vertical wall triangles and merge coplanar pairs sharing an edge
 * into convex 4-vertex quads (12 floats) so rectangular walls have no diagonal
 * gap. Single triangles stay 9 floats. Horizontal floors/ceilings are skipped.
 */
export function solidFaces(part) {
  if (!solid.has(part.slot)) return null;
  const positions = part.attributes.position.array, index = part.index;
  const count = index?.length ?? positions.length / 3;
  const { minArea, facesPerPart } = frame.street;
  const minAreaSq4 = 4 * minArea * minArea;
  const candidates = [];
  for (let i = 0; i + 2 < count; i += 3) {
    const a = 3 * (index ? index[i] : i), b = 3 * (index ? index[i + 1] : i + 1), c = 3 * (index ? index[i + 2] : i + 2);
    const x = positions[b] - positions[a], y = positions[b + 1] - positions[a + 1], z = positions[b + 2] - positions[a + 2];
    const u = positions[c] - positions[a], v = positions[c + 1] - positions[a + 1], w = positions[c + 2] - positions[a + 2];
    const nx = y * w - z * v, ny = z * u - x * w, nz = x * v - y * u;
    const lenSq = nx * nx + ny * ny + nz * nz;
    if (!(lenSq > minAreaSq4)) continue;
    // Skip horizontal slabs (floors/ceilings/flat roofs) that are edge-on from street level.
    if (ny * ny > 0.15 * lenSq) continue;
    const invLen = 1 / Math.sqrt(lenSq);
    candidates.push({
      area: 0.5 * Math.sqrt(lenSq),
      verts: [a, b, c],
      keys: [vertexKey(positions, a), vertexKey(positions, b), vertexKey(positions, c)],
      nx: nx * invLen, ny: ny * invLen, nz: nz * invLen,
      used: false,
    });
  }
  if (!candidates.length) return [];

  // Index edges to merge coplanar vertical triangle pairs into convex quads.
  const byEdge = new Map();
  for (let i = 0; i < candidates.length; i++) {
    const keys = candidates[i].keys;
    for (let e = 0; e < 3; e++) {
      const k = edgeKey(keys[e], keys[(e + 1) % 3]);
      let list = byEdge.get(k);
      if (!list) { list = []; byEdge.set(k, list); }
      list.push(i);
    }
  }

  const merged = [];
  for (let i = 0; i < candidates.length; i++) {
    const t0 = candidates[i];
    if (t0.used) continue;
    let quad = null;
    for (let e = 0; e < 3 && !quad; e++) {
      const k0 = t0.keys[e], k1 = t0.keys[(e + 1) % 3];
      const peers = byEdge.get(edgeKey(k0, k1));
      if (!peers) continue;
      for (const j of peers) {
        if (j === i) continue;
        const t1 = candidates[j];
        if (t1.used) continue;
        const dot = t0.nx * t1.nx + t0.ny * t1.ny + t0.nz * t1.nz;
        if (dot < 0.99999) continue;
        const opp1 = t1.keys.findIndex(k => k !== k0 && k !== k1);
        if (opp1 < 0) continue;
        if (Math.abs(planeDistance(positions, t0, t1.verts[opp1])) > 0.002) continue;
        const vA = t0.verts[e], vB = t1.verts[opp1], vC = t0.verts[(e + 1) % 3], vD = t0.verts[(e + 2) % 3];
        // Verify convexity along the shared normal: all 4 corner cross products must agree with (nx, ny, nz).
        const ring = [vA, vB, vC, vD];
        let convex = true;
        for (let r = 0; r < 4; r++) {
          const p0 = ring[r], p1 = ring[(r + 1) % 4], p2 = ring[(r + 2) % 4];
          const ex1 = positions[p1] - positions[p0], ey1 = positions[p1 + 1] - positions[p0 + 1], ez1 = positions[p1 + 2] - positions[p0 + 2];
          const ex2 = positions[p2] - positions[p1], ey2 = positions[p2 + 1] - positions[p1 + 1], ez2 = positions[p2 + 2] - positions[p1 + 2];
          const cx = ey1 * ez2 - ez1 * ey2, cy = ez1 * ex2 - ex1 * ez2, cz = ex1 * ey2 - ey1 * ex2;
          if (cx * t0.nx + cy * t0.ny + cz * t0.nz <= 0) { convex = false; break; }
        }
        if (!convex) continue;
        t0.used = true;
        t1.used = true;
        quad = { area: t0.area + t1.area, verts: ring };
        break;
      }
    }
    if (quad) {
      merged.push(quad);
    } else {
      t0.used = true;
      merged.push({ area: t0.area, verts: t0.verts });
    }
  }

  merged.sort((left, right) => right.area - left.area);
  if (merged.length > facesPerPart) merged.length = facesPerPart;
  return merged.map(({ verts }) => verts.flatMap(i => [positions[i], positions[i + 1], positions[i + 2]]));
}
