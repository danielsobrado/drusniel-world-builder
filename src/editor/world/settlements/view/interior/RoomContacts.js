/** Low vertices of the actual scanned or procedural model, in room coordinates. */
export class RoomContacts {
  points = [];

  constructor(settings, floor) {
    this.floor = floor;
    this.settings = settings;
  }

  spacingAt(y) {
    return Math.abs(y - this.floor) <= this.settings.baseTolerance ? this.settings.footSpacing : this.settings.spacing;
  }

  record(piece, floor, positions, start) {
    const elevated = piece.type === 'candle' || piece.type === 'tableware';
    if (!elevated && !['stool', 'bench', 'table', 'cask'].includes(piece.type)) return;
    const y = floor + (elevated ? piece.y : 0);
    const { baseTolerance } = this.settings;
    const unique = new Set();
    for (let i = start; i < positions.length; i += 3) {
      if (Math.abs(positions[i + 1] - y) > baseTolerance) continue;
      const x = positions[i], z = positions[i + 2];
      const key = Math.round(x / baseTolerance) + ',' + Math.round(z / baseTolerance);
      if (unique.has(key)) continue;
      unique.add(key);
      this.points.push(x, y, z);
    }
  }

  /** Filter once per upward board segment. Only the nearest base darkens a sample. */
  select(a, b, c, d) {
    const { radius, baseTolerance } = this.settings;
    const x0 = Math.min(a[0], b[0], c[0], d[0]) - radius, x1 = Math.max(a[0], b[0], c[0], d[0]) + radius;
    const z0 = Math.min(a[2], b[2], c[2], d[2]) - radius, z1 = Math.max(a[2], b[2], c[2], d[2]) + radius;
    const p = this.points;
    const near = [];
    for (let i = 0; i < p.length; i += 3) {
      if (Math.abs(p[i + 1] - a[1]) <= baseTolerance && p[i] >= x0 && p[i] <= x1 && p[i + 2] >= z0 && p[i + 2] <= z1) {
        near.push(p[i], p[i + 2]);
      }
    }
    return near.length ? near : null;
  }

  shade(point, near) {
    const { radius, darkening } = this.settings;
    let distance = radius * radius;
    for (let i = 0; i < near.length; i += 2) {
      const dx = near[i] - point[0], dz = near[i + 1] - point[2];
      distance = Math.min(distance, dx * dx + dz * dz);
    }
    const t = 1 - distance / (radius * radius);
    return 1 - darkening * t * t;
  }
}
