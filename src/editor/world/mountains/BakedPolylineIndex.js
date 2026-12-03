const MAX_BUCKETS_PER_AXIS = 32;
const MAX_SEGMENT_REFERENCES = 1_000_000;
const EMPTY = Object.freeze([]);

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

/** Index expanded segment bounds, clipped to the actual bake grid. */
export class BakedPolylineIndex {
  constructor(features, influenceRadius, { originX, originZ, maxX, maxZ, spacingMeters }) {
    this.groups = features.map((feature, index) => ({
      index, points: feature.points,
      segments: Array.from({ length: Math.max(0, feature.points.length - 1) }, (_, i) => i),
    }));
    this.originX = originX;
    this.originZ = originZ;
    this.maxX = maxX;
    this.maxZ = maxZ;
    this.bucketSize = Math.max(spacingMeters * 8,
      (maxX - originX) / MAX_BUCKETS_PER_AXIS, (maxZ - originZ) / MAX_BUCKETS_PER_AXIS);
    this.columns = Math.floor((maxX - originX) / this.bucketSize) + 1;
    this.rows = Math.floor((maxZ - originZ) / this.bucketSize) + 1;
    this.buckets = new Array(this.columns * this.rows);
    let references = 0;
    for (const group of this.groups) {
      const radius = influenceRadius(features[group.index]);
      if (!Number.isFinite(radius)) {
        this.buckets = null;
        return;
      }
      if (!(radius > 0)) continue;
      for (const segment of group.segments) {
        const [ax, az] = group.points[segment];
        const [bx, bz] = group.points[segment + 1];
        const left = Math.min(ax, bx) - radius, right = Math.max(ax, bx) + radius;
        const top = Math.min(az, bz) - radius, bottom = Math.max(az, bz) + radius;
        if (right < originX || left > maxX || bottom < originZ || top > maxZ) continue;
        const x0 = clamp(Math.floor((left - originX) / this.bucketSize), 0, this.columns - 1);
        const x1 = clamp(Math.floor((right - originX) / this.bucketSize), 0, this.columns - 1);
        const z0 = clamp(Math.floor((top - originZ) / this.bucketSize), 0, this.rows - 1);
        const z1 = clamp(Math.floor((bottom - originZ) / this.bucketSize), 0, this.rows - 1);
        references += (x1 - x0 + 1) * (z1 - z0 + 1);
        if (references > MAX_SEGMENT_REFERENCES) {
          this.buckets = null;
          return;
        }
        for (let z = z0; z <= z1; z += 1) {
          for (let x = x0; x <= x1; x += 1) {
            const i = z * this.columns + x;
            const bucket = this.buckets[i] ??= [];
            let entry = bucket[bucket.length - 1];
            if (entry?.index !== group.index) {
              entry = { index: group.index, points: group.points, segments: [] };
              bucket.push(entry);
            }
            entry.segments.push(segment);
          }
        }
      }
    }
  }

  candidates(x, z) {
    if (x < this.originX || x > this.maxX || z < this.originZ || z > this.maxZ) return EMPTY;
    if (!this.buckets) return this.groups;
    const bx = Math.floor((x - this.originX) / this.bucketSize);
    const bz = Math.floor((z - this.originZ) / this.bucketSize);
    return this.buckets[bz * this.columns + bx] ?? EMPTY;
  }
}

/** Preserve segment order and the original nearest-point tie rule. */
export function nearestBakedSegment(x, z, group, out) {
  let best = Infinity;
  let bestSegment = 0;
  let bestT = 0;
  for (const segment of group.segments) {
    const [ax, az] = group.points[segment];
    const [bx, bz] = group.points[segment + 1];
    const dx = bx - ax, dz = bz - az;
    const lengthSquared = dx * dx + dz * dz;
    const t = lengthSquared > 1e-9 ? clamp(((x - ax) * dx + (z - az) * dz) / lengthSquared, 0, 1) : 0;
    const distance = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
    if (distance < best) {
      best = distance;
      bestSegment = segment;
      bestT = t;
    }
  }
  out.distance = best;
  out.segment = bestSegment;
  out.t = bestT;
  return out;
}
