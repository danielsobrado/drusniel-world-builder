/**
 * Switchbacks for graded roads. A route is cut into even windows; where the
 * ground climbs between a window's ends faster than `targetGrade`, the window
 * is zig-zagged across its corridor (legs alternating `corridorMeters` either
 * side of the centre line) with just enough legs to make it long enough to
 * hold the grade. Window ends stay on the centre line, so neighbours join.
 * Depends only on the points and the ground, so it is deterministic.
 *
 * Positions are cells; lengths metres.
 */
export function addSwitchbacks(points, {
  metersPerCell, sampleHeight, targetGrade, windowMeters, corridorMeters, minLegMeters,
}) {
  if (points.length < 2 || !(corridorMeters > 0)) return points;
  const distances = new Float64Array(points.length);
  for (let i = 1; i < points.length; i += 1) {
    distances[i] = distances[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z) * metersPerCell;
  }
  const length = distances[points.length - 1];
  const windows = Math.max(1, Math.round(length / windowMeters));
  const span = length / windows;
  const maxLegs = Math.max(1, Math.floor(span / minLegMeters));
  const at = (along) => locate(points, distances, along);
  const result = [points[0]];
  let next = 1;
  for (let window = 0; window < windows; window += 1) {
    const start = window * span;
    const end = window === windows - 1 ? length : start + span;
    const rise = Math.abs(sampleHeight(at(end).x, at(end).z) - sampleHeight(at(start).x, at(start).z));
    const legs = rise / span > targetGrade ? legsFor(at, start, span, rise / targetGrade, corridorMeters, metersPerCell, maxLegs) : 1;
    if (legs === 1) {
      while (next < points.length && distances[next] <= end) result.push(points[next++]);
      continue;
    }
    while (next < points.length && distances[next] <= start) next += 1;
    const head = at(start);
    if (Math.hypot(head.x - result.at(-1).x, head.z - result.at(-1).z) > 1e-9) result.push({ x: head.x, z: head.z });
    result.push(...zigzag(at, start, span, legs, corridorMeters / metersPerCell).slice(1));
    while (next < points.length && distances[next] <= end) next += 1;
  }
  if (result.at(-1) !== points.at(-1)) {
    const last = points.at(-1);
    if (Math.hypot(last.x - result.at(-1).x, last.z - result.at(-1).z) > 1e-9) result.push(last);
  }
  return result;
}

/** Fewest legs whose zig-zag reaches `needed` metres; the most allowed if none does. */
function legsFor(at, start, span, needed, corridorMeters, metersPerCell, maxLegs) {
  for (let legs = 2; legs <= maxLegs; legs += 1) {
    if (polylineMeters(zigzag(at, start, span, legs, corridorMeters / metersPerCell), metersPerCell) >= needed) return legs;
  }
  return maxLegs;
}

function zigzag(at, start, span, legs, offsetCells) {
  const result = [];
  for (let leg = 0; leg <= legs; leg += 1) {
    const point = at(start + span * leg / legs);
    const side = leg === 0 || leg === legs ? 0 : (leg % 2 ? 1 : -1) * offsetCells;
    result.push({ x: point.x + point.nx * side, z: point.z + point.nz * side });
  }
  return result;
}

function polylineMeters(points, metersPerCell) {
  let meters = 0;
  for (let i = 1; i < points.length; i += 1) meters += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  return meters * metersPerCell;
}

/** Point at an arclength, with the unit normal of its segment. */
function locate(points, distances, along) {
  let low = 0;
  let high = points.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (distances[mid] <= along) low = mid;
    else high = mid;
  }
  const a = points[low];
  const b = points[high];
  const segment = distances[high] - distances[low];
  const t = segment > 0 ? Math.max(0, Math.min(1, (along - distances[low]) / segment)) : 0;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const norm = Math.hypot(dx, dz) || 1;
  return { x: a.x + dx * t, z: a.z + dz * t, nx: -dz / norm, nz: dx / norm };
}
