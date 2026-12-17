/** Capture a support once in footprint space, before emitting the final receiver meshes. */
export class RoomContacts {
  bases = [];
  owner = -1;

  constructor(settings, floor) {
    this.floor = floor;
    this.settings = settings;
    this.remaining = settings.extraVertices;
  }

  spacingAt(y) {
    return Math.abs(y - this.floor) <= this.settings.baseTolerance ? this.settings.footSpacing : this.settings.spacing;
  }

  record(owner, { positions: p, indices }, start, first) {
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
    const points = [], seen = new Set();
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    function add(x, z) {
      const key = Math.round(x / baseTolerance) + ',' + Math.round(z / baseTolerance);
      if (seen.has(key)) return;
      seen.add(key);
      points.push(x, z);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    for (let i = first; i < indices.length; i += 3) {
      for (let j = 0; j < 3; j++) {
        const a = indices[i + j] * 3, b = indices[i + (j + 1) % 3] * 3;
        if (p[a + 1] > y + baseTolerance) continue;
        add(p[a], p[a + 2]);
        if (p[b + 1] > y + baseTolerance) continue;
        const dx = p[b] - p[a], dz = p[b + 2] - p[a + 2];
        const steps = Math.ceil(Math.hypot(dx, dz) / radius);
        for (let k = 1; k < steps; k++) add(p[a] + dx * k / steps, p[a + 2] + dz * k / steps);
      }
    }
    if (points.length) this.bases.push({ owner, y, x0, x1, z0, z1, points });
  }

  /** Filter once per receiving face. A piece cannot cast a contact on itself. */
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
      const gap = Math.max(0, Math.abs(near[i + 2] - point[1]) - baseTolerance);
      distance = Math.min(distance, dx * dx + dz * dz + gap * gap);
    }
    const t = 1 - distance / (radius * radius);
    return 1 - darkening * t * t;
  }
}
