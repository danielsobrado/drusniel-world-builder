// P3 roof runoff (04-weathering, Geometry 4–5): each roof face's projected area goes
// to its downhill eaves (or its known gutter outlet), crosses shared valleys to the next
// lower face, and lands on the receiver texels within .75 m. Runoff is conserved:
// distributed + rejected equals the total projected roof area.

const SEGMENT_M = 0.25;
const MAX_TRANSFERS = 16;
const LANDING_RADIUS_M = 0.75;
const LANDING_SIGMA_M = 0.30;
const EDGE_EPSILON = 1e-6;

function projectedArea(polygon) {
  let twice = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    twice += a[0] * b[2] - b[0] * a[2];
  }
  return Math.abs(twice) / 2;
}

function centroid(polygon) {
  const sum = polygon.reduce((acc, p) => [acc[0] + p[0], acc[1] + p[1], acc[2] + p[2]], [0, 0, 0]);
  return sum.map(c => c / polygon.length);
}

function sameXZ(a, b) {
  return Math.abs(a[0] - b[0]) < EDGE_EPSILON && Math.abs(a[2] - b[2]) < EDGE_EPSILON;
}

/** Unit roof normal pointing up. */
function upNormal(polygon) {
  const n = [0, 0, 0];
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    n[0] += (a[1] - b[1]) * (a[2] + b[2]);
    n[1] += (a[2] - b[2]) * (a[0] + b[0]);
    n[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const length = Math.hypot(...n) || 1;
  const sign = n[1] < 0 ? -1 : 1;
  return n.map(c => sign * c / length);
}

/** Edges with gravity weights: lengthXZ * max(0, dot(downslope XZ, outward XZ)). */
export function roofEdges(face) {
  const { polygon } = face;
  const N = upNormal(polygon);
  // d = g - N*dot(N,g) with g = (0,-1,0)
  const d = [N[0] * N[1], -1 + N[1] * N[1], N[2] * N[1]];
  const dLength = Math.hypot(d[0], d[2]);
  const c = centroid(polygon);
  const edges = polygon.map((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    const ex = b[0] - a[0];
    const ez = b[2] - a[2];
    const lengthXZ = Math.hypot(ex, ez);
    // Outward: the edge perpendicular that points away from the centroid.
    let ox = ez / (lengthXZ || 1);
    let oz = -ex / (lengthXZ || 1);
    const mx = (a[0] + b[0]) / 2 - c[0];
    const mz = (a[2] + b[2]) / 2 - c[2];
    if (ox * mx + oz * mz < 0) {
      ox = -ox;
      oz = -oz;
    }
    const along = dLength > 1e-9 ? Math.max(0, (d[0] * ox + d[2] * oz) / dLength) : 0;
    return { a, b, lengthXZ, weight: lengthXZ * along };
  });
  let total = edges.reduce((sum, e) => sum + e.weight, 0);
  if (!(total > 0)) {
    for (const edge of edges) edge.weight = edge.lengthXZ;
    total = edges.reduce((sum, e) => sum + e.weight, 0);
  }
  for (const edge of edges) edge.share = total > 0 ? edge.weight / total : 0;
  return edges;
}

/**
 * Route every roof face's runoff to landing points.
 * @param {{ id: string, polygon: number[][], outlet?: { id: string, position: number[] } }[]} faces
 * @returns {{ points: { x: number, z: number, y: number, area: number, outletId: string }[], total: number, rejected: number }}
 */
export function routeRoofRunoff(faces) {
  const byId = new Map(faces.map(face => [face.id, { ...face, edges: roofEdges(face), area: projectedArea(face.polygon), y: centroid(face.polygon)[1] }]));
  const ordered = [...byId.keys()].sort();
  const points = [];
  let total = 0;
  let rejected = 0;

  const neighbourAcross = (face, edge) => {
    let best = null;
    for (const id of ordered) {
      if (id === face.id) continue;
      const other = byId.get(id);
      const shares = other.edges.some(e => (sameXZ(e.a, edge.a) && sameXZ(e.b, edge.b)) || (sameXZ(e.a, edge.b) && sameXZ(e.b, edge.a)));
      if (!shares || other.y > face.y || (other.y === face.y && id > face.id)) continue;
      if (!best || other.y < best.y || (other.y === best.y && id < best.id)) best = other;
    }
    return best;
  };

  const route = (face, area, visited, transfers, entryEdge = null) => {
    if (face.outlet) {
      points.push({ x: face.outlet.position[0], y: face.outlet.position[1], z: face.outlet.position[2], area, outletId: face.outlet.id });
      return;
    }
    const edges = entryEdge ? face.edges.filter(e => !(sameXZ(e.a, entryEdge.b) && sameXZ(e.b, entryEdge.a)) && !(sameXZ(e.a, entryEdge.a) && sameXZ(e.b, entryEdge.b))) : face.edges;
    const sum = edges.reduce((s, e) => s + e.share, 0);
    if (!(sum > 0)) {
      rejected += area;
      return;
    }
    for (const edge of edges) {
      const edgeArea = area * edge.share / sum;
      if (edgeArea === 0) continue;
      const neighbour = neighbourAcross(face, edge);
      if (neighbour) {
        if (visited.has(neighbour.id) || transfers >= MAX_TRANSFERS) rejected += edgeArea;
        else route(neighbour, edgeArea, new Set([...visited, neighbour.id]), transfers + 1, edge);
        continue;
      }
      const segments = Math.max(1, Math.ceil(edge.lengthXZ / SEGMENT_M - 1e-9));
      for (let k = 0; k < segments; k += 1) {
        const t = (k + 0.5) / segments;
        points.push({
          x: edge.a[0] + (edge.b[0] - edge.a[0]) * t,
          y: edge.a[1] + (edge.b[1] - edge.a[1]) * t,
          z: edge.a[2] + (edge.b[2] - edge.a[2]) * t,
          area: edgeArea / segments,
          outletId: `${face.id}#${edge.a.join(',')}`,
        });
      }
    }
  };

  for (const id of ordered) {
    const face = byId.get(id);
    total += face.area;
    route(face, face.area, new Set([id]), 0);
  }
  points.sort((p, q) => (p.outletId < q.outletId ? -1 : p.outletId > q.outletId ? 1 : p.x - q.x || p.z - q.z));
  return { points, total, rejected };
}

/**
 * Spread landing areas over texel centres within .75 m by a normalized Gaussian (σ .30 m);
 * a point with no texel in reach goes to the nearest valid texel. A point whose own texel
 * lies outside this page belongs to the neighbouring page and is counted as `offPage`.
 * @param {{ originX: number, originZ: number, side: number, texelM: number, valid?: (i: number, j: number) => boolean }} grid
 * @returns {{ areas: Float64Array, offPage: number }} raw landed area per texel (m²)
 */
export function landRunoff(points, grid) {
  const { originX, originZ, side, texelM, valid = () => true } = grid;
  const areas = new Float64Array(side * side);
  const reach = Math.ceil(LANDING_RADIUS_M / texelM) + 1;
  let offPage = 0;
  for (const point of points) {
    const ci = Math.floor((point.x - originX) / texelM);
    const cj = Math.floor((point.z - originZ) / texelM);
    if (ci < 0 || cj < 0 || ci >= side || cj >= side) {
      offPage += point.area;
      continue;
    }
    const taps = [];
    let nearest = null;
    for (let j = cj - reach; j <= cj + reach; j += 1) {
      for (let i = ci - reach; i <= ci + reach; i += 1) {
        if (i < 0 || j < 0 || i >= side || j >= side || !valid(i, j)) continue;
        const dx = originX + (i + 0.5) * texelM - point.x;
        const dz = originZ + (j + 0.5) * texelM - point.z;
        const d2 = dx * dx + dz * dz;
        if (!nearest || d2 < nearest.d2) nearest = { i, j, d2 };
        if (d2 <= LANDING_RADIUS_M * LANDING_RADIUS_M) taps.push([j * side + i, Math.exp(-d2 / (2 * LANDING_SIGMA_M ** 2))]);
      }
    }
    if (!taps.length && nearest) taps.push([nearest.j * side + nearest.i, 1]);
    if (!taps.length) {
      offPage += point.area;
      continue;
    }
    const sum = taps.reduce((s, [, w]) => s + w, 0);
    for (const [index, w] of taps) areas[index] += point.area * w / sum;
  }
  return { areas, offPage };
}

/** drip = 1 - exp(-areaM2 / 2), from summed raw area. */
export function dripFromArea(areaM2) {
  return 1 - Math.exp(-Math.max(0, areaM2) / 2);
}
