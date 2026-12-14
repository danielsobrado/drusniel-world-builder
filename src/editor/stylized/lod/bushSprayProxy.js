import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three/webgpu';

// The authored shrub kit uses separate 3×3 and 3×4 UV grids for its curved leaf sprays.
const STEM_ATLAS_END = 0.21;
const MIN_SPRAYS = 12;
const MAX_SPREAD = 1.36;

function islands(index, count) {
  const parent = Uint32Array.from({ length: count }, (_, i) => i);
  function root(i) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  for (let i = 0; i < index.length; i += 3) {
    const a = root(index[i]);
    parent[root(index[i + 1])] = a;
    parent[root(index[i + 2])] = a;
  }
  const groups = new Map();
  for (let i = 0; i < count; i++) {
    const id = root(i);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(i);
  }
  return groups.values();
}

function spray(vertices, uv, position) {
  if (vertices.length !== 9 && vertices.length !== 12) return null;
  const u = new Set(), v = new Set();
  for (const i of vertices) {
    u.add(uv.getX(i));
    v.add(uv.getY(i));
  }
  if (u.size !== 3 || v.size * u.size !== vertices.length) return null;
  const corners = [];
  for (const y of [Math.min(...v), Math.max(...v)]) {
    for (const x of [Math.min(...u), Math.max(...u)]) {
      const i = vertices.find(j => uv.getX(j) === x && uv.getY(j) === y);
      if (i === undefined) return null;
      corners.push(i);
    }
  }
  const points = corners.map(i => new Vector3().fromBufferAttribute(position, i));
  const center = points.reduce((sum, p) => sum.add(p), new Vector3()).multiplyScalar(0.25);
  // Fit the plane through the curved blade instead of joining only its drooping ends.
  const offset = new Vector3(), vertex = new Vector3();
  for (const i of vertices) offset.add(vertex.fromBufferAttribute(position, i));
  offset.divideScalar(vertices.length).sub(center);
  for (const p of points) p.add(offset);
  center.add(offset);
  const area = points[3].clone().sub(points[0]).cross(points[2].clone().sub(points[1])).length() * 0.5;
  return area > 0 ? { corners, points, center, area, nearest: Infinity } : null;
}

// Opposite vertices of the first and last stem rings form a tapered strip.
function stemStrip(vertices, position, uv, offset) {
  const values = vertices.map(i => uv.getY(i));
  const corners = [];
  for (const v of [Math.min(...values), Math.max(...values)]) {
    const ring = vertices.filter(i => uv.getY(i) === v).sort((a, b) => uv.getX(a) - uv.getX(b));
    if (ring.length < 3) return null;
    const start = Math.floor((ring.length - 1) * offset);
    corners.push(ring[start], ring[start + Math.floor(ring.length / 2)]);
  }
  const points = corners.map(i => new Vector3().fromBufferAttribute(position, i));
  return { corners, points };
}

function rootStrips(stems, position, uv, bounds) {
  const strips = [];
  const height = bounds.max.y - bounds.min.y;
  for (const vertices of stems) {
    const ys = vertices.map(i => position.getY(i));
    if (Math.min(...ys) > bounds.min.y + height * 0.2 || Math.max(...ys) < bounds.min.y + height * 0.25) continue;
    const strip = stemStrip(vertices, position, uv, 0);
    if (strip) strips.push(strip);
    if (strip && stems.length === 1) strips.push(stemStrip(vertices, position, uv, 0.25));
  }
  return strips;
}

// Greedy coverage keeps isolated tips before doubling up in dense clumps.
function selectSprays(sprays, budget) {
  const selected = [];
  while (selected.length < budget && sprays.length) {
    let best = 0, score = -1;
    const last = selected.at(-1);
    for (let i = 0; i < sprays.length; i++) {
      const s = sprays[i];
      if (last) s.nearest = Math.min(s.nearest, s.center.distanceToSquared(last.center));
      const coverage = last ? s.area * s.nearest : s.area;
      if (coverage > score) {
        best = i;
        score = coverage;
      }
    }
    selected.push(sprays.splice(best, 1)[0]);
  }
  return selected;
}

/** Fold each curved spray into a single quad with its original atlas rectangle and normals. */
export function createBushSprayProxy(source, maxTriangles) {
  const { position, normal, uv } = source.attributes;
  if (!source.index || !normal || !uv || source.attributes.color) return null;
  const sprays = [], stems = [];
  let maxU = 0;
  for (let i = 0; i < uv.count; i++) maxU = Math.max(maxU, uv.getX(i));
  for (const vertices of islands(source.index.array, position.count)) {
    if (vertices.every(i => uv.getX(i) < maxU * STEM_ATLAS_END)) {
      if (vertices.length >= 20) stems.push(vertices);
      continue;
    }
    const card = spray(vertices, uv, position);
    if (card) sprays.push(card);
  }
  if (sprays.length < MIN_SPRAYS) return null;
  const area = cards => cards.reduce((sum, card) => sum + card.area, 0);
  const total = area(sprays);
  if (!source.boundingBox) source.computeBoundingBox();
  const stemsToKeep = rootStrips(stems, position, uv, source.boundingBox);
  const budget = Math.floor(maxTriangles / 2) - stemsToKeep.length;
  if (budget < MIN_SPRAYS) return null;
  const selected = selectSprays(sprays, budget);
  const spread = Math.min(MAX_SPREAD, Math.sqrt(total / area(selected)));
  const positions = [], normals = [], uvs = [], indices = [];
  for (const { points, corners, center } of [...selected, ...stemsToKeep]) {
    const base = positions.length / 3;
    corners.forEach((i, j) => {
      const p = points[j];
      if (center) p.sub(center).multiplyScalar(spread).add(center);
      source.boundingBox.clampPoint(p, p);
      positions.push(p.x, p.y, p.z);
      normals.push(normal.getX(i), normal.getY(i), normal.getZ(i));
      uvs.push(uv.getX(i), uv.getY(i));
    });
    indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData.proxyKind = 'leaf-cards';
  return geometry;
}
