import { cubicBezierPathBounds, sampleCubicBezierPath } from '../curve/CubicBezierPath.js';
import { survivingIntervals } from '../masonry/OpeningLayout.js';
import { constructionShellLinearRgb } from '../render/ConstructionShellMaterials.js';

/**
 * Worker-safe semantic compound HLOD compiler (`L2` band) for multi-wall castles,
 * fortifications, and semantic workshop envelopes.
 *
 * Architectural invariant (`AGENTS.md`):
 *   Derived strictly from canonical semantic inputs (`ConstructionRecord` curves,
 *   dimensions, and semantic `features` / `WorkshopEnvelope` volumes) in cluster-local
 *   coordinates — NEVER by inspecting or QEM-decimating generated masonry stone meshes.
 */

export const COMPOUND_CELL_METERS = 256; // 2x2 WorldCells (2 * 128 m)
const FOUNDATION_OVERLAP = 0.25;
const SEAM_EPSILON = 1e-5;
// Linear equivalent of `#8d8879` default soft-stone ribbon (`sRGB -> linear`).
const DEFAULT_LINEAR_RGB = Object.freeze([0.266, 0.246, 0.191]);

export function constructionCompoundCellForBounds(bounds, cellMeters = COMPOUND_CELL_METERS) {
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cz = (bounds.minZ + bounds.maxZ) * 0.5;
  const bx = Math.floor(cx / cellMeters);
  const bz = Math.floor(cz / cellMeters);
  return {
    bx,
    bz,
    clusterId: `hlod:construction:L2:${bx}:${bz}`,
    origin: {
      x: bx * cellMeters + cellMeters * 0.5,
      z: bz * cellMeters + cellMeters * 0.5,
    },
  };
}

export function constructionCompoundCellForRecord(record, cellMeters = COMPOUND_CELL_METERS) {
  if (!record?.path || record.path.type !== 'cubicBezier') return null;
  return constructionCompoundCellForBounds(cubicBezierPathBounds(record.path), cellMeters);
}

function resolveRecordLinearColor(record) {
  return constructionShellLinearRgb(record?.style?.key) ?? DEFAULT_LINEAR_RGB;
}

function majorOpeningsForSampledPath(record, sampled) {
  const features = record.features ?? record.path?.features;
  if (!Array.isArray(features) || features.length === 0) return [];
  const order = [];
  const ends = new Map();
  for (const pt of sampled.points) {
    if (!ends.has(pt.segmentId)) order.push(pt.segmentId);
    ends.set(pt.segmentId, Math.max(ends.get(pt.segmentId) ?? 0, pt.distance));
  }
  const ranges = new Map();
  let prevEnd = 0;
  for (let i = 0; i < order.length; i += 1) {
    const segId = order[i];
    const end = i === order.length - 1 ? sampled.totalDistance : ends.get(segId);
    ranges.set(segId, { start: prevEnd, end });
    prevEnd = end;
  }
  const out = [];
  for (const f of features) {
    // Keep major gates/portals (>= 1.2 m wide) open in the compound silhouette;
    // narrow arrow slits contribute to `geometricError` instead of extra far triangles.
    if (!(f.width >= 1.2) || !(f.height > 0.5)) continue;
    const range = ranges.get(f.segmentId);
    if (!range) continue;
    out.push({
      ...f,
      profile: 'flat',
      s: range.start + (range.end - range.start) * f.arcFraction,
    });
  }
  return out;
}

class CompoundGeometrySink {
  constructor(initialQuadEstimate = 64) {
    const vertCap = Math.max(64, initialQuadEstimate * 4);
    const idxCap = Math.max(96, initialQuadEstimate * 6);
    this.positions = new Float32Array(vertCap * 3);
    this.normals = new Float32Array(vertCap * 3);
    this.colors = new Float32Array(vertCap * 3);
    this.uvs = new Float32Array(vertCap * 2);
    this.indices = new Uint32Array(idxCap);
    this.vertCount = 0;
    this.idxCount = 0;
  }

  #ensureVertices(extra) {
    const needed = (this.vertCount + extra) * 3;
    if (needed <= this.positions.length) return;
    let nextVerts = this.positions.length / 3;
    while (nextVerts * 3 < needed) nextVerts *= 2;
    const grow = (old, stride) => {
      const next = new Float32Array(nextVerts * stride);
      next.set(old);
      return next;
    };
    this.positions = grow(this.positions, 3);
    this.normals = grow(this.normals, 3);
    this.colors = grow(this.colors, 3);
    this.uvs = grow(this.uvs, 2);
  }

  #ensureIndices(extra) {
    const needed = this.idxCount + extra;
    if (needed <= this.indices.length) return;
    let nextCap = this.indices.length;
    while (nextCap < needed) nextCap *= 2;
    const next = new Uint32Array(nextCap);
    next.set(this.indices);
    this.indices = next;
  }

  pushVertex(x, y, z, nx, ny, nz, color, shade, u, v) {
    this.#ensureVertices(1);
    const i3 = this.vertCount * 3;
    const i2 = this.vertCount * 2;
    this.positions[i3] = x;
    this.positions[i3 + 1] = y;
    this.positions[i3 + 2] = z;
    this.normals[i3] = nx;
    this.normals[i3 + 1] = ny;
    this.normals[i3 + 2] = nz;
    this.colors[i3] = color[0] * shade;
    this.colors[i3 + 1] = color[1] * shade;
    this.colors[i3 + 2] = color[2] * shade;
    this.uvs[i2] = u;
    this.uvs[i2 + 1] = v;
    return this.vertCount++;
  }

  /** Emit a flat-shaded quad `(p0, p1, p2, p3)` with exact outward analytical normal. */
  emitQuad(p0, p1, p2, p3, color, shade = 1) {
    const ux = p1.x - p0.x, uy = p1.y - p0.y, uz = p1.z - p0.z;
    const vx = p2.x - p0.x, vy = p2.y - p0.y, vz = p2.z - p0.z;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-8) return;
    nx /= len; ny /= len; nz /= len;

    this.#ensureVertices(4);
    this.#ensureIndices(6);
    const v0 = this.pushVertex(p0.x, p0.y, p0.z, nx, ny, nz, color, shade, p0.u, p0.v);
    const v1 = this.pushVertex(p1.x, p1.y, p1.z, nx, ny, nz, color, shade, p1.u, p1.v);
    const v2 = this.pushVertex(p2.x, p2.y, p2.z, nx, ny, nz, color, shade, p2.u, p2.v);
    const v3 = this.pushVertex(p3.x, p3.y, p3.z, nx, ny, nz, color, shade, p3.u, p3.v);
    const o = this.idxCount;
    this.indices[o] = v0;
    this.indices[o + 1] = v1;
    this.indices[o + 2] = v2;
    this.indices[o + 3] = v0;
    this.indices[o + 4] = v2;
    this.indices[o + 5] = v3;
    this.idxCount += 6;
  }

  finalize() {
    if (this.vertCount === 0 || this.idxCount === 0) return null;
    const positions = this.positions.slice(0, this.vertCount * 3);
    const normals = this.normals.slice(0, this.vertCount * 3);
    const colors = this.colors.slice(0, this.vertCount * 3);
    const uvs = this.uvs.slice(0, this.vertCount * 2);
    const IndexType = this.vertCount <= 65535 ? Uint16Array : Uint32Array;
    const indices = new IndexType(this.idxCount);
    for (let i = 0; i < this.idxCount; i += 1) indices[i] = this.indices[i];

    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i], y = positions[i + 1], z = positions[i + 2];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    let maxRadiusSq = 0;
    for (let i = 0; i < positions.length; i += 3) {
      const dx = positions[i] - cx, dy = positions[i + 1] - cy, dz = positions[i + 2] - cz;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq > maxRadiusSq) maxRadiusSq = dSq;
    }

    return {
      positions,
      normals,
      colors,
      uvs,
      indices,
      sphere: { center: [cx, cy, cz], radius: Math.sqrt(maxRadiusSq) },
      aabb: { minX, maxX, minY, maxY, minZ, maxZ },
    };
  }
}

function emitSemanticWallRecord(sink, record, origin, sampleHeight, { chordError, maxSpacing }) {
  const sampled = sampleCubicBezierPath(record.path, { chordError, maxSpacing });
  const points = sampled.points;
  if (!points || points.length < 2) return 0;

  const thickness = Math.max(0.2, record.dimensions?.thickness ?? 1.2);
  const halfW = thickness * 0.5;
  const wallHeight = Math.max(0.4, record.dimensions?.height ?? 4.0);
  const color = resolveRecordLinearColor(record);
  const openings = majorOpeningsForSampledPath(record, sampled);

  const sections = points.map((pt) => {
    const grade = typeof sampleHeight === 'function' ? (sampleHeight(pt.x, pt.z) ?? 0) : 0;
    return {
      distance: pt.distance,
      grade,
      wallHeight,
      bottom: grade - FOUNDATION_OVERLAP,
      top: grade + wallHeight,
      lx: pt.x + pt.normalX * halfW - origin.x,
      lz: pt.z + pt.normalZ * halfW - origin.z,
      rx: pt.x - pt.normalX * halfW - origin.x,
      rz: pt.z - pt.normalZ * halfW - origin.z,
    };
  });

  const stationAt = (dist) => {
    if (dist <= sections[0].distance) return sections[0];
    const last = sections[sections.length - 1];
    if (dist >= last.distance) return last;
    for (let i = 1; i < sections.length; i += 1) {
      const a = sections[i - 1], b = sections[i];
      if (b.distance < dist) continue;
      const span = b.distance - a.distance;
      const t = span > 0 ? (dist - a.distance) / span : 0;
      const lerp = (u, v) => u + (v - u) * t;
      return {
        distance: dist,
        grade: lerp(a.grade, b.grade),
        wallHeight: lerp(a.wallHeight, b.wallHeight),
        bottom: lerp(a.bottom, b.bottom),
        top: lerp(a.top, b.top),
        lx: lerp(a.lx, b.lx),
        lz: lerp(a.lz, b.lz),
        rx: lerp(a.rx, b.rx),
        rz: lerp(a.rz, b.rz),
      };
    }
    return last;
  };

  for (let i = 0; i < sections.length - 1; i += 1) {
    const a = sections[i], b = sections[i + 1];
    const from = a.distance, to = b.distance;
    const hit = openings.filter(op => (op.s + op.width * 0.5 > from + SEAM_EPSILON) && (op.s - op.width * 0.5 < to - SEAM_EPSILON));

    if (hit.length === 0) {
      // Left face
      sink.emitQuad(
        { x: a.lx, y: a.bottom, z: a.lz, u: a.distance, v: -FOUNDATION_OVERLAP },
        { x: a.lx, y: a.top, z: a.lz, u: a.distance, v: a.wallHeight },
        { x: b.lx, y: b.top, z: b.lz, u: b.distance, v: b.wallHeight },
        { x: b.lx, y: b.bottom, z: b.lz, u: b.distance, v: -FOUNDATION_OVERLAP },
        color, 0.96,
      );
      // Right face
      sink.emitQuad(
        { x: a.rx, y: a.top, z: a.rz, u: a.distance, v: a.wallHeight },
        { x: a.rx, y: a.bottom, z: a.rz, u: a.distance, v: -FOUNDATION_OVERLAP },
        { x: b.rx, y: b.bottom, z: b.rz, u: b.distance, v: -FOUNDATION_OVERLAP },
        { x: b.rx, y: b.top, z: b.rz, u: b.distance, v: b.wallHeight },
        color, 0.88,
      );
    } else {
      const levels = [-FOUNDATION_OVERLAP];
      for (const op of hit) {
        if (op.sill > 0 && op.sill < wallHeight) levels.push(op.sill);
        const crown = op.sill + op.height;
        if (crown > 0 && crown < wallHeight) levels.push(crown);
      }
      levels.push(wallHeight);
      levels.sort((u, v) => u - v);
      for (let li = 0; li < levels.length - 1; li += 1) {
        const low = levels[li], high = levels[li + 1];
        if (high - low < 0.05) continue;
        const mid = (low + high) * 0.5;
        const spans = survivingIntervals([from, to], hit, mid);
        for (const [s0, s1] of spans) {
          const sa = stationAt(s0), sb = stationAt(s1);
          const ya0 = sa.grade + low, ya1 = Math.min(sa.top, sa.grade + high);
          const yb0 = sb.grade + low, yb1 = Math.min(sb.top, sb.grade + high);
          sink.emitQuad(
            { x: sa.lx, y: ya0, z: sa.lz, u: s0, v: low },
            { x: sa.lx, y: ya1, z: sa.lz, u: s0, v: high },
            { x: sb.lx, y: yb1, z: sb.lz, u: s1, v: high },
            { x: sb.lx, y: yb0, z: sb.lz, u: s1, v: low },
            color, 0.96,
          );
          sink.emitQuad(
            { x: sa.rx, y: ya1, z: sa.rz, u: s0, v: high },
            { x: sa.rx, y: ya0, z: sa.rz, u: s0, v: low },
            { x: sb.rx, y: yb0, z: sb.rz, u: s1, v: low },
            { x: sb.rx, y: yb1, z: sb.rz, u: s1, v: high },
            color, 0.88,
          );
        }
      }
    }

    // Top crown face
    sink.emitQuad(
      { x: a.lx, y: a.top, z: a.lz, u: a.distance, v: a.wallHeight },
      { x: a.rx, y: a.top, z: a.rz, u: a.distance, v: a.wallHeight + thickness },
      { x: b.rx, y: b.top, z: b.rz, u: b.distance, v: b.wallHeight + thickness },
      { x: b.lx, y: b.top, z: b.lz, u: b.distance, v: b.wallHeight },
      color, 1.06,
    );
  }

  // End caps
  const first = sections[0];
  sink.emitQuad(
    { x: first.lx, y: first.bottom, z: first.lz, u: 0, v: -FOUNDATION_OVERLAP },
    { x: first.rx, y: first.bottom, z: first.rz, u: thickness, v: -FOUNDATION_OVERLAP },
    { x: first.rx, y: first.top, z: first.rz, u: thickness, v: first.wallHeight },
    { x: first.lx, y: first.top, z: first.lz, u: 0, v: first.wallHeight },
    color, 0.92,
  );
  const last = sections[sections.length - 1];
  sink.emitQuad(
    { x: last.lx, y: last.bottom, z: last.lz, u: 0, v: -FOUNDATION_OVERLAP },
    { x: last.lx, y: last.top, z: last.lz, u: 0, v: last.wallHeight },
    { x: last.rx, y: last.top, z: last.rz, u: thickness, v: last.wallHeight },
    { x: last.rx, y: last.bottom, z: last.rz, u: thickness, v: -FOUNDATION_OVERLAP },
    color, 0.92,
  );

  // Conservative geometric error: curve chord approximation + omitted masonry relief/small openings
  const allFeatures = record.features ?? record.path?.features;
  const hasNarrowOpenings = Array.isArray(allFeatures)
    && allFeatures.some(f => f.width > 0 && f.width < 1.2);
  return chordError + 0.45 + (hasNarrowOpenings ? 0.35 : 0);
}

/**
 * Emit semantic workshop volume envelopes (`rect` / `cylinder` / `gable`) directly
 * from `ResolvedWorkshopModel` / `ProceduralWorkshopComposition` descriptors.
 */
function emitSemanticWorkshopEnvelope(sink, env, origin, sampleHeight) {
  const wx = env.x ?? 0;
  const wz = env.z ?? 0;
  const yaw = env.yaw ?? 0;
  const width = Math.max(0.5, env.width ?? (env.radius ? env.radius * 2 : 6));
  const depth = Math.max(0.5, env.depth ?? (env.radius ? env.radius * 2 : 6));
  const height = Math.max(0.5, env.height ?? 5);
  const roofRise = Math.max(0, env.roofRise ?? (env.roof ? Math.min(width, depth) * 0.38 : 0));
  const wallColor = env.wallColor ?? DEFAULT_LINEAR_RGB;
  const roofColor = env.roofColor ?? [0.22, 0.20, 0.19];
  const baseGrade = Number.isFinite(env.baseY)
    ? env.baseY
    : (typeof sampleHeight === 'function' ? (sampleHeight(wx, wz) ?? 0) : 0);
  const y0 = baseGrade - FOUNDATION_OVERLAP;
  const y1 = baseGrade + height;

  if (env.shape === 'cylinder') {
    const sides = 8;
    const r = Math.max(0.4, env.radius ?? width * 0.5);
    const ring = [];
    for (let i = 0; i < sides; i += 1) {
      const a = yaw + (i / sides) * Math.PI * 2;
      ring.push({ x: wx + Math.cos(a) * r - origin.x, z: wz + Math.sin(a) * r - origin.z, u: (i / sides) * 2 * Math.PI * r });
    }
    const apexY = y1 + roofRise;
    const cx = wx - origin.x, cz = wz - origin.z;
    for (let i = 0; i < sides; i += 1) {
      const a = ring[i], b = ring[(i + 1) % sides];
      sink.emitQuad(
        { x: a.x, y: y0, z: a.z, u: a.u, v: 0 },
        { x: b.x, y: y0, z: b.z, u: b.u, v: 0 },
        { x: b.x, y: y1, z: b.z, u: b.u, v: height },
        { x: a.x, y: y1, z: a.z, u: a.u, v: height },
        wallColor, 0.90 + 0.1 * (i % 2),
      );
      sink.emitQuad(
        { x: a.x, y: y1, z: a.z, u: 0, v: 0 },
        { x: b.x, y: y1, z: b.z, u: 1, v: 0 },
        { x: cx, y: apexY, z: cz, u: 0.5, v: 1 },
        { x: cx, y: apexY, z: cz, u: 0.5, v: 1 },
        roofColor, 1.0,
      );
    }
    return r * (1 - Math.cos(Math.PI / sides)) + 0.55;
  }

  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const corner = (lx, lz) => ({
    x: wx + cos * lx - sin * lz - origin.x,
    z: wz + sin * lx + cos * lz - origin.z,
  });
  const hw = width * 0.5, hd = depth * 0.5;
  const c = [corner(-hw, -hd), corner(hw, -hd), corner(hw, hd), corner(-hw, hd)];
  for (let s = 0; s < 4; s += 1) {
    const a = c[s], b = c[(s + 1) % 4];
    const span = Math.hypot(b.x - a.x, b.z - a.z);
    sink.emitQuad(
      { x: a.x, y: y0, z: a.z, u: 0, v: 0 },
      { x: b.x, y: y0, z: b.z, u: span, v: 0 },
      { x: b.x, y: y1, z: b.z, u: span, v: height },
      { x: a.x, y: y1, z: a.z, u: 0, v: height },
      wallColor, s % 2 ? 0.98 : 0.86,
    );
  }
  if (roofRise > 0.05) {
    const r0 = width >= depth ? corner(-hw, 0) : corner(0, -hd);
    const r1 = width >= depth ? corner(hw, 0) : corner(0, hd);
    const ry = y1 + roofRise;
    if (width >= depth) {
      sink.emitQuad({ ...c[0], y: y1, u: 0, v: 0 }, { ...c[1], y: y1, u: width, v: 0 }, { ...r1, y: ry, u: width, v: hd }, { ...r0, y: ry, u: 0, v: hd }, roofColor, 0.95);
      sink.emitQuad({ ...c[2], y: y1, u: 0, v: 0 }, { ...c[3], y: y1, u: width, v: 0 }, { ...r0, y: ry, u: width, v: hd }, { ...r1, y: ry, u: 0, v: hd }, roofColor, 1.05);
    } else {
      sink.emitQuad({ ...c[1], y: y1, u: 0, v: 0 }, { ...c[2], y: y1, u: depth, v: 0 }, { ...r1, y: ry, u: depth, v: hw }, { ...r0, y: ry, u: 0, v: hw }, roofColor, 0.95);
      sink.emitQuad({ ...c[3], y: y1, u: 0, v: 0 }, { ...c[0], y: y1, u: depth, v: 0 }, { ...r0, y: ry, u: depth, v: hw }, { ...r1, y: ry, u: 0, v: hw }, roofColor, 1.05);
    }
  } else {
    sink.emitQuad({ ...c[0], y: y1, u: 0, v: 0 }, { ...c[1], y: y1, u: width, v: 0 }, { ...c[2], y: y1, u: width, v: depth }, { ...c[3], y: y1, u: 0, v: depth }, roofColor, 1.02);
  }
  return 0.75;
}

/**
 * Compile a compound `L2` HLOD cluster payload suitable for `HlodClusterCodec` and WebGPU upload.
 */
export function compileConstructionCompoundHlod({
  clusterId,
  origin,
  records = [],
  workshopEnvelopes = [],
  sampleHeight = null,
  chordError = 0.45,
  maxSpacing = 4.0,
}) {
  if ((!records || records.length === 0) && (!workshopEnvelopes || workshopEnvelopes.length === 0)) {
    return null;
  }
  const quadEstimate = (records?.length ?? 0) * 32 + (workshopEnvelopes?.length ?? 0) * 10;
  const sink = new CompoundGeometrySink(quadEstimate);
  let maxError = 0.75;

  const orderedRecords = [...(records ?? [])].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  for (const record of orderedRecords) {
    if (record?.path?.type !== 'cubicBezier') continue;
    const err = emitSemanticWallRecord(sink, record, origin, sampleHeight, { chordError, maxSpacing });
    if (err > maxError) maxError = err;
  }

  for (const env of workshopEnvelopes ?? []) {
    const err = emitSemanticWorkshopEnvelope(sink, env, origin, sampleHeight);
    if (err > maxError) maxError = err;
  }

  const built = sink.finalize();
  if (!built) return null;

  return {
    kind: 'construction',
    clusterId,
    origin: { x: origin.x, z: origin.z },
    ...built,
    geometricError: Math.round(maxError * 1000) / 1000,
  };
}
