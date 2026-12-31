import { Line3, Triangle, Vector3 } from 'three';

const point = (mesh, i) => new Vector3().fromArray(mesh.positions, i * 3);

// Valleys writes independent tubes, with a repeated vertex along each UV seam.
function tubes(mesh) {
  const { indices } = mesh;
  const result = [];
  let i = 0, start = 0;
  while (i < indices.length) {
    const stride = indices[i + 1] - start;
    if (!(stride >= 4 && stride <= mesh.positions.length / 3)) throw new Error('Invalid Valleys wood ring');
    let end = start;
    do {
      for (let a = end; a < end + stride - 1; a++) {
        for (const index of [a, a + stride, a + 1, a + 1, a + stride, a + stride + 1]) {
          if (indices[i++] !== index) throw new Error('Unexpected Valleys wood topology');
        }
      }
      end += stride;
    } while (indices[i] === end);
    const rings = [];
    for (let at = start; at <= end; at += stride) {
      const center = new Vector3();
      for (let j = 0; j < stride - 1; j++) center.add(point(mesh, at + j));
      center.divideScalar(stride - 1);
      const x = point(mesh, at).sub(center);
      const radius = x.length();
      const y = point(mesh, at + 1).sub(center).projectOnPlane(x).normalize();
      rings.push({ center, radius, x: x.normalize(), y, v: mesh.uvs[2 * at + 1] });
    }
    result.push({ start, sides: stride - 1, rings });
    start = end + stride;
  }
  if (start * 3 !== mesh.positions.length) throw new Error('Incomplete Valleys wood strips');
  return result;
}

function nearLeaves(tip, foliage, limit) {
  const face = new Triangle(), nearest = new Vector3();
  const { indices, positions } = foliage;
  for (let i = 0; i < indices.length; i += 3) {
    face.a.fromArray(positions, 3 * indices[i]);
    face.b.fromArray(positions, 3 * indices[i + 1]);
    face.c.fromArray(positions, 3 * indices[i + 2]);
    if (face.closestPointToPoint(tip, nearest).distanceToSquared(tip) <= limit * limit) return true;
  }
  return false;
}

function attached(base, parents) {
  const segment = new Line3(), nearest = new Vector3();
  return parents.some(({ rings }) => rings.some((b, i) => {
    if (!i) return false;
    const a = rings[i - 1];
    segment.set(a.center, b.center);
    const t = segment.closestPointToPointParameter(base.center, true);
    const reach = a.radius + (b.radius - a.radius) * t + base.radius;
    return segment.at(t, nearest).distanceToSquared(base.center) <= reach * reach;
  }));
}

function parentRadiusAt(base, parents) {
  const segment = new Line3(), nearest = new Vector3();
  let bestDistSq = Infinity, bestRadius = 0;
  for (const { rings } of parents) {
    for (let i = 1; i < rings.length; i++) {
      const a = rings[i - 1], b = rings[i];
      segment.set(a.center, b.center);
      const t = segment.closestPointToPointParameter(base.center, true);
      const dSq = segment.at(t, nearest).distanceToSquared(base.center);
      const r = a.radius + (b.radius - a.radius) * t;
      if (dSq <= (r + base.radius) ** 2 && dSq < bestDistSq) {
        bestDistSq = dSq;
        bestRadius = r;
      }
    }
  }
  return bestRadius;
}

function addCollar({ rings }, { collarAt: t, flare, sweep }, parentRadius = 0) {
  const [a, b] = rings;
  const dir = b.center.clone().sub(a.center);
  const len = dir.length();
  const baseRadius = a.radius;
  const horizontal = len > 1e-4 ? Math.hypot(dir.x, dir.z) / len : 0;
  const center = a.center.clone().lerp(b.center, t);
  center.y += sweep * Math.min(baseRadius, Math.hypot(dir.x, dir.z));
  const x = a.x.clone().lerp(b.x, t).normalize();
  const y = a.y.clone().lerp(b.y, t).projectOnPlane(x).normalize();
  // Only flare true side branches that fit strictly inside the parent trunk's radius:
  // vertical trunk continuations stay flush (zero overhang lip), and side collars taper
  // monotonically from trunk wall -> rings[1] -> bough (zero bulbous sausage pinch).
  const maxBase = parentRadius > 0 ? parentRadius * 0.90 : baseRadius;
  const canFlareBase = horizontal >= 0.45 && maxBase > baseRadius * 1.02;
  const flaredBase = canFlareBase ? Math.min(baseRadius * (1 + flare * 0.85), maxBase) : baseRadius;
  a.radius = flaredBase;
  const interp = baseRadius + (b.radius - baseRadius) * t;
  const radius = canFlareBase ? Math.min(interp * (1 + flare * 0.25), flaredBase * 0.98) : interp;
  rings.splice(1, 0, { center, radius, x, y, v: a.v + (b.v - a.v) * t });
}

function writeTube(out, mesh, { start, sides, rings, refined = sides }) {
  const offset = out.positions.length / 3;
  const repeats = mesh.uvs[2 * (start + sides)];
  for (const [row, ring] of rings.entries()) {
    const prev = rings[Math.max(0, row - 1)], next = rings[Math.min(row + 1, rings.length - 1)];
    const tangent = next.center.clone().sub(prev.center);
    const taper = tangent.lengthSq() ? (prev.radius - next.radius) / tangent.length() : 0;
    tangent.normalize();
    for (let j = 0; j <= refined; j++) {
      if (refined === sides) {
        const k = start + row * (sides + 1) + j;
        out.positions.push(...mesh.positions.subarray(k * 3, k * 3 + 3));
        out.normals.push(...mesh.normals.subarray(k * 3, k * 3 + 3));
        out.uvs.push(...mesh.uvs.subarray(k * 2, k * 2 + 2));
      } else {
        const angle = (j % refined) * Math.PI * 2 / refined;
        const radial = ring.x.clone().multiplyScalar(Math.cos(angle)).addScaledVector(ring.y, Math.sin(angle));
        out.positions.push(...ring.center.clone().addScaledVector(radial, ring.radius).toArray());
        out.normals.push(...radial.addScaledVector(tangent, taper).normalize().toArray());
        out.uvs.push(repeats * j / refined, ring.v);
      }
      if (row && j < refined) {
        const a = offset + (row - 1) * (refined + 1) + j, b = a + refined + 1;
        out.indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
}

export function finishBranches({ wood, foliage }, settings, maxTriangles) {
  if (!settings?.enabled) return wood;
  const { sides, collarAt, tipClearance } = settings;
  if (!Number.isInteger(sides) || sides < 4 || !(collarAt > 0 && collarAt < 1) ||
      ![settings.flare, settings.sweep, tipClearance].every(v => Number.isFinite(v) && v >= 0)) {
    throw new Error('Invalid Valleys branch settings');
  }
  const limbs = tubes(wood);
  const terminal = limb => limb.start > 0 && limb.sides === 3 && limb.rings.length <= 4;
  const parents = limbs.filter(limb => !terminal(limb));
  let room = maxTriangles - (wood.indices.length + foliage.indices.length) / 3;
  const kept = limbs.filter(limb => {
    if (!terminal(limb)) return true;
    const base = limb.rings[0], tip = limb.rings[limb.rings.length - 1];
    const hasChild = limbs.some(other => other !== limb && attached(other.rings[0], [limb]));
    if (hasChild || (attached(base, parents) && (!foliage.indices.length || nearLeaves(tip.center, foliage, tipClearance)))) return true;
    room += 2 * limb.sides * (limb.rings.length - 1);
    return false;
  });
  const boughs = parents.filter(limb => limb.start && limb.sides > 3 && limb.sides < sides);
  boughs.sort((a, b) => b.rings[0].radius - a.rings[0].radius);
  for (const limb of boughs) {
    const rows = limb.rings.length;
    const cost = 2 * (sides * rows - limb.sides * (rows - 1));
    if (room < cost) continue;
    room -= cost;
    limb.refined = sides;
    const otherParents = parents.filter(other => other !== limb);
    addCollar(limb, settings, parentRadiusAt(limb.rings[0], otherParents));
  }
  const out = { positions: [], normals: [], uvs: [], indices: [] };
  for (const limb of kept) writeTube(out, wood, limb);
  return { positions: new Float32Array(out.positions), normals: new Float32Array(out.normals),
    uvs: new Float32Array(out.uvs), indices: new Uint32Array(out.indices) };
}
