/** Capture a support once in footprint space, before emitting the final receiver meshes. */
export class RoomContacts {
  bases = [];
  owner = -1;

  constructor(settings, floor) {
    this.floor = floor;
    this.settings = settings;
    this.remaining = settings.extraVertices;
  }

  // Both passes visit the same construction members, even when receiver tessellation differs.
  beginPiece(builder, index) {
    this.parent = this.owner = index;
    this.serial = 0;
    this.start = builder.positions?.length;
    this.first = builder.indices?.length;
  }

  boundary(builder, entering) {
    if (builder.collectContacts) {
      this.record(this.owner, builder, this.start, this.first);
      this.start = builder.positions.length;
      this.first = builder.indices.length;
    }
    this.owner = entering ? this.parent + '/' + ++this.serial : this.parent;
  }

  spacingAt(y) {
    return Math.abs(y - this.floor) <= this.settings.baseTolerance ? this.settings.footSpacing : this.settings.spacing;
  }

  record(owner, { positions: p, normals, indices }, start, first) {
    if (p.length === start) return;
    const { baseTolerance, radius } = this.settings;
    let low = Infinity, high = -Infinity;
    for (let i = start; i < p.length; i += 3) {
      low = Math.min(low, p[i + 1]);
      high = Math.max(high, p[i + 1]);
    }
    if (high < this.floor - baseTolerance) return;
    // Feet may be sunk slightly below the bearing plane. Keep disconnected feet separate.
    const y = Math.max(this.floor, low);
    const planes = new Map();
    const bottom = new Bearing(owner, y, baseTolerance, Math.min(radius, this.spacingAt(y)));
    planes.set(y, bottom);
    for (let i = first; i < indices.length; i += 3) {
      const u = indices[i] * 3, v = indices[i + 1] * 3, w = indices[i + 2] * 3;
      const level = p[u + 1];
      let bearing = bottom;
      // Only a level underside can introduce another plane. Side grids and top caps cannot.
      if (level > y + baseTolerance && level === p[v + 1] && level === p[w + 1]) {
        if (!normals || normals[u + 1] + normals[v + 1] + normals[w + 1] >= 0) continue;
        bearing = planes.get(level);
        if (!bearing) {
          bearing = new Bearing(owner, level, baseTolerance, Math.min(radius, this.spacingAt(level)));
          planes.set(level, bearing);
        }
      }
      bearing.edge(p, u, v);
      bearing.edge(p, v, w);
      bearing.edge(p, w, u);
    }
    for (const plane of planes.values()) {
      if (plane.points.length) this.bases.push(plane.finish());
    }
  }

  /** Filter once per receiving face. Exclude the receiving member, keeping sibling supports. */
  select(a, b, c, d) {
    const { radius, baseTolerance } = this.settings;
    const x0 = Math.min(a[0], b[0], c[0], d[0]) - radius, x1 = Math.max(a[0], b[0], c[0], d[0]) + radius;
    const z0 = Math.min(a[2], b[2], c[2], d[2]) - radius, z1 = Math.max(a[2], b[2], c[2], d[2]) + radius;
    const bottom = Math.min(a[1], b[1], c[1], d[1]), top = Math.max(a[1], b[1], c[1], d[1]);
    let near = null;
    for (const base of this.bases) {
      if (base.owner === this.owner || base.y < bottom - baseTolerance || base.y > top + baseTolerance
        || base.x1 < x0 || base.x0 > x1 || base.z1 < z0 || base.z0 > z1) continue;
      const p = base.points;
      for (let i = 0; i < p.length; i += 2) {
        if (p[i] >= x0 && p[i] <= x1 && p[i + 1] >= z0 && p[i + 1] <= z1) {
          (near ??= []).push(p[i], p[i + 1], base.y);
        }
      }
    }
    return near;
  }

  shade(point, near) {
    const { radius, darkening, baseTolerance } = this.settings;
    let distance = radius * radius;
    for (let i = 0; i < near.length; i += 3) {
      const dx = near[i] - point[0], dz = near[i + 1] - point[2];
      const gap = Math.abs(near[i + 2] - point[1]) * radius / baseTolerance;
      distance = Math.min(distance, dx * dx + dz * dz + gap * gap);
    }
    const t = 1 - distance / (radius * radius);
    return 1 - darkening * t * t;
  }
}

class Bearing {
  points = [];
  seen = new Set();
  x0 = Infinity;
  x1 = -Infinity;
  z0 = Infinity;
  z1 = -Infinity;

  constructor(owner, y, tolerance, spacing) {
    Object.assign(this, { owner, y, tolerance, spacing });
  }

  add(x, z) {
    const key = Math.round(x / this.tolerance) + ',' + Math.round(z / this.tolerance);
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.points.push(x, z);
    this.x0 = Math.min(this.x0, x);
    this.x1 = Math.max(this.x1, x);
    this.z0 = Math.min(this.z0, z);
    this.z1 = Math.max(this.z1, z);
  }

  edge(p, a, b) {
    if (p[a + 1] > this.y + this.tolerance) return;
    this.add(p[a], p[a + 2]);
    if (p[b + 1] > this.y + this.tolerance) return;
    const dx = p[b] - p[a], dz = p[b + 2] - p[a + 2];
    const steps = Math.ceil(Math.hypot(dx, dz) / this.spacing);
    for (let k = 1; k < steps; k++) this.add(p[a] + dx * k / steps, p[a + 2] + dz * k / steps);
  }

  finish() {
    this.seen = null;
    return this;
  }
}
