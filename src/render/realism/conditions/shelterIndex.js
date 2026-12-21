// P3 shelter (docs/plans/visual-realism/04-weathering-2026-12-20.md, Geometry 1–3):
// weather-blocking faces in canonical 4 m XZ bins, five upward rays per receiver
// walked with a 2D grid DDA, and ground rain access from the clear rays.

const BIN_M = 4;
const RAY_OFFSETS = Object.freeze([[0, 0], [0.35, 0], [-0.35, 0], [0, 0.35], [0, -0.35]]);
const CLIP_ABOVE_M = 32;
const SURFACE_LIFT_M = 0.01;
const MIN_T = 0.005;
const MIN_DENOMINATOR = 1e-6;

const binKey = (bx, bz) => `${bx},${bz}`;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function polygonNormal(points) {
  // Newell's method: robust for any planar polygon winding.
  const n = [0, 0, 0];
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    n[0] += (a[1] - b[1]) * (a[2] + b[2]);
    n[1] += (a[2] - b[2]) * (a[0] + b[0]);
    n[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const length = Math.hypot(...n);
  if (length < 1e-12) throw new Error('degenerate blocker polygon');
  return n.map(c => c / length);
}

function insidePolygon2D(px, py, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Drop the axis the normal points along so the polygon test runs in 2D. */
function planarProjector(normal) {
  const a = normal.map(Math.abs);
  if (a[1] >= a[0] && a[1] >= a[2]) return p => [p[0], p[2]];
  if (a[0] >= a[2]) return p => [p[1], p[2]];
  return p => [p[0], p[1]];
}

export class ShelterIndex {
  /**
   * @param {{ known?: (bx: number, bz: number) => boolean }} [options] whether a bin's
   *   neighbourhood is loaded; an unknown bin invalidates any ray that visits it
   */
  constructor({ known = () => true } = {}) {
    this.bins = new Map();
    this.faces = new Map();
    this.known = known;
    this.top = -Infinity;
  }

  /**
   * Add a weather barrier: a planar polygon in canonical metres with optional holes
   * (semantic apertures). Foliage, ornaments, particles and glass are not barriers.
   * @param {{ id: string, polygon: number[][], holes?: number[][][], structureId?: string }} face
   */
  add(face) {
    const normal = polygonNormal(face.polygon);
    const project = planarProjector(normal);
    const entry = Object.freeze({
      id: face.id,
      albedo: face.albedo ?? null,
      irradiance: face.irradiance ?? null,
      solid: face.solid !== false,
      structureId: face.structureId ?? null,
      origin: face.polygon[0],
      normal,
      project,
      outline: face.polygon.map(project),
      holes: (face.holes ?? []).map(hole => hole.map(project)),
      top: Math.max(...face.polygon.map(p => p[1])),
    });
    this.faces.set(face.id, entry);
    this.top = Math.max(this.top, entry.top);
    const xs = face.polygon.map(p => p[0]);
    const zs = face.polygon.map(p => p[2]);
    for (let bx = Math.floor(Math.min(...xs) / BIN_M); bx <= Math.floor(Math.max(...xs) / BIN_M); bx += 1) {
      for (let bz = Math.floor(Math.min(...zs) / BIN_M); bz <= Math.floor(Math.max(...zs) / BIN_M); bz += 1) {
        const key = binKey(bx, bz);
        if (!this.bins.has(key)) this.bins.set(key, []);
        this.bins.get(key).push(entry);
      }
    }
    return entry;
  }

  /** Remove every face of a structure (an edit or a removal); returns the removed ids. */
  removeStructure(structureId) {
    const removed = [];
    for (const [id, face] of this.faces) {
      if (face.structureId !== structureId) continue;
      this.faces.delete(id);
      removed.push(id);
    }
    for (const [key, list] of this.bins) {
      const kept = list.filter(face => this.faces.has(face.id));
      if (kept.length) this.bins.set(key, kept);
      else this.bins.delete(key);
    }
    this.top = Math.max(-Infinity, ...[...this.faces.values()].map(f => f.top));
    return removed;
  }

  /** Bins a ray's XZ segment crosses (Amanatides–Woo), in order. */
  *visit(x0, z0, x1, z1) {
    let bx = Math.floor(x0 / BIN_M);
    let bz = Math.floor(z0 / BIN_M);
    const ex = Math.floor(x1 / BIN_M);
    const ez = Math.floor(z1 / BIN_M);
    yield [bx, bz];
    const dx = x1 - x0;
    const dz = z1 - z0;
    const sx = Math.sign(dx);
    const sz = Math.sign(dz);
    const tdx = sx ? BIN_M / Math.abs(dx) : Infinity;
    const tdz = sz ? BIN_M / Math.abs(dz) : Infinity;
    let tx = sx > 0 ? ((bx + 1) * BIN_M - x0) / dx : sx < 0 ? (bx * BIN_M - x0) / dx : Infinity;
    let tz = sz > 0 ? ((bz + 1) * BIN_M - z0) / dz : sz < 0 ? (bz * BIN_M - z0) / dz : Infinity;
    for (let guard = 0; guard < 4096 && (bx !== ex || bz !== ez); guard += 1) {
      if (tx < tz) {
        if (tx > 1) break;
        bx += sx;
        tx += tdx;
      } else {
        if (tz > 1) break;
        bz += sz;
        tz += tdz;
      }
      yield [bx, bz];
    }
  }

  /**
   * The nearest barrier a ray meets within tMax.
   * @returns {{ t: number, face: object }|null|undefined} the hit, null when clear,
   *   undefined when an unknown bin was visited before any hit
   */
  firstHit(origin, direction, tMax, sourceFaceId = null) {
    const end = [origin[0] + direction[0] * tMax, origin[2] + direction[2] * tMax];
    const tested = new Set();
    const visited = new Set();
    let best = null;
    for (const [bx, bz] of this.visit(origin[0], origin[2], end[0], end[1])) {
      if (!this.known(bx, bz)) return best && visited.has(best.bin) ? best.hit : undefined;
      visited.add(binKey(bx, bz));
      for (const face of this.bins.get(binKey(bx, bz)) ?? []) {
        if (tested.has(face.id) || face.id === sourceFaceId) continue;
        tested.add(face.id);
        const denominator = dot(direction, face.normal);
        if (Math.abs(denominator) < MIN_DENOMINATOR) continue;
        const t = dot(sub(face.origin, origin), face.normal) / denominator;
        if (t <= MIN_T || t > tMax) continue;
        const point = [origin[0] + direction[0] * t, origin[1] + direction[1] * t, origin[2] + direction[2] * t];
        const hit = face.project(point);
        if (!insidePolygon2D(hit[0], hit[1], face.outline)) continue;
        if (face.holes.some(hole => insidePolygon2D(hit[0], hit[1], hole))) continue;
        // Equal depths resolve by canonical face id.
        if (!best || t < best.hit.t - 1e-9 || (Math.abs(t - best.hit.t) <= 1e-9 && face.id < best.hit.face.id)) {
          best = { hit: { t, face }, bin: binKey(Math.floor(point[0] / BIN_M), Math.floor(point[2] / BIN_M)) };
        }
      }
      // A face spans bins: its hit is final once the bin holding the hit point has been
      // visited, because any nearer face is registered in a bin the DDA has already walked.
      if (best && visited.has(best.bin)) return best.hit;
    }
    return best ? best.hit : null;
  }

  /**
   * Whether a ray from `origin` along unit `direction` reaches the clip height unblocked.
   * @returns {boolean|null} true clear, false blocked, null when an unknown bin was visited
   */
  rayClear(origin, direction, sourceFaceId = null) {
    const yTop = Math.max(origin[1] + CLIP_ABOVE_M, this.top);
    const hit = this.firstHit(origin, direction, (yTop - origin[1]) / direction[1], sourceFaceId);
    return hit === undefined ? null : hit === null;
  }

  /**
   * Ground rain access at a receiver: .60 for the vertical ray, .10 for each of four
   * leaning rays. null while any visited neighbourhood is unknown (keep the host result).
   */
  access(point, normal = [0, 1, 0], sourceFaceId = null) {
    const origin = [point[0] + normal[0] * SURFACE_LIFT_M, point[1] + normal[1] * SURFACE_LIFT_M, point[2] + normal[2] * SURFACE_LIFT_M];
    const clear = [];
    for (const [ox, oz] of RAY_OFFSETS) {
      const length = Math.hypot(ox, 1, oz);
      const result = this.rayClear(origin, [ox / length, 1 / length, oz / length], sourceFaceId);
      if (result === null) return null;
      clear.push(result ? 1 : 0);
    }
    return 0.6 * clear[0] + 0.1 * (clear[1] + clear[2] + clear[3] + clear[4]);
  }
}

export { polygonNormal };
