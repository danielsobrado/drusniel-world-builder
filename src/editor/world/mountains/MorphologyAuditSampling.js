/** Clip a segment against the union of prepared tile rectangles. */
export function coveredSegmentIntervals(a, b, rectangles) {
  const intervals = [];
  for (const rectangle of rectangles) {
    let lo = 0;
    let hi = 1;
    for (const [origin, delta, min, max] of [
      [a.x, b.x - a.x, rectangle.minX, rectangle.maxX],
      [a.z, b.z - a.z, rectangle.minZ, rectangle.maxZ],
    ]) {
      if (delta === 0) {
        if (origin < min || origin > max) { lo = 1; hi = 0; break; }
        continue;
      }
      const first = (min - origin) / delta;
      const second = (max - origin) / delta;
      lo = Math.max(lo, Math.min(first, second));
      hi = Math.min(hi, Math.max(first, second));
      if (hi < lo) break;
    }
    if (hi > lo) intervals.push([lo, hi]);
  }
  intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [];
  for (const interval of intervals) {
    const last = merged[merged.length - 1];
    if (last && interval[0] <= last[1]) last[1] = Math.max(last[1], interval[1]);
    else merged.push(interval);
  }
  return merged;
}

/** Sample only covered intervals; never compare across gaps or zero-length segments. */
export function scanCoveredPolyline(points, rectangles, { stepCells, metersPerCell, budget, sample, visit }) {
  let previous = null;
  let distance = 0;
  let sampledMeters = 0;
  let samples = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length === 0) continue;
    const intervals = coveredSegmentIntervals(a, b, rectangles);
    for (const [lo, hi] of intervals) {
      const count = Math.max(1, Math.ceil((hi - lo) * length / stepCells));
      for (let j = 0; j <= count; j += 1) {
        const t = lo + (hi - lo) * j / count;
        const along = (distance + t * length) * metersPerCell;
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        if (previous && Math.abs(along - previous.along) < 1e-7) continue;
        if (budget.remaining <= 0) {
          budget.exhausted = true;
          return { samples, sampledMeters };
        }
        budget.remaining -= 1;
        const value = sample(x, z);
        const current = { x, z, along, value };
        const gap = previous ? along - previous.along : Infinity;
        const linked = j > 0 && gap <= stepCells * metersPerCell + 1e-6 ? previous : null;
        visit(current, linked);
        if (linked) sampledMeters += gap;
        samples += 1;
        previous = current;
      }
    }
    distance += length;
  }
  return { samples, sampledMeters };
}
