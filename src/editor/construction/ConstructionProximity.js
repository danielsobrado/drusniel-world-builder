import { controlPointsForSegment } from './curve/CubicBezierPath.js';

/** How far a cut stroke's tip reaches for a wall to preview an opening on. */
const CUT_PREVIEW_RADIUS = 1.5;

/** The rectangle that covers `points`. */
function boundsOf(points) {
  const bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const point of points) {
    bounds.minX = Math.min(bounds.minX, point.x);
    bounds.maxX = Math.max(bounds.maxX, point.x);
    bounds.minZ = Math.min(bounds.minZ, point.z);
    bounds.maxZ = Math.max(bounds.maxZ, point.z);
  }
  return bounds;
}

/**
 * The rectangle a path covers, from its control points rather than its anchors.
 *
 * A cubic stays inside the hull of its control polygon, and the control polygon
 * reaches further than the anchors do. Bounds built from the anchors would
 * therefore shrink past the curve where it bulges, and a wall that bulges toward
 * a stroke would be filtered out of the very query that needs it.
 */
function pathBounds(path) {
  return boundsOf(path.segments.flatMap((segment) => controlPointsForSegment(path, segment)));
}

/** Gap between two axis-aligned rectangles, zero when they overlap. */
function rectangleGap(a, b) {
  const dx = Math.max(b.minX - a.maxX, a.minX - b.maxX, 0);
  const dz = Math.max(b.minZ - a.maxZ, a.minZ - b.maxZ, 0);
  return Math.hypot(dx, dz);
}

/**
 * Constructions a stroke could cut into, nearest first.
 *
 * `resolveCutStroke` intersects the stroke with every path it is handed. That is
 * affordable once, on release, and is not affordable on every pointer sample of
 * a drag. Rectangle-to-rectangle distance is the cheap prefilter, and both
 * rectangles are built to be supersets of the geometry they stand for, so a wall
 * the cut would actually touch cannot fall outside the query.
 *
 * @param stroke the sampled `{ x, z }` points, tip last.
 * @param radius how far outside the wall's footprint still counts, in metres.
 */
export function constructionsNear(records, stroke, radius = CUT_PREVIEW_RADIUS) {
  if (!Array.isArray(stroke) || stroke.length === 0) return [];
  const strokeBounds = boundsOf(stroke);
  const tipBounds = boundsOf([stroke.at(-1)]);
  const found = [];
  for (const record of records) {
    if (record.path?.type !== 'cubicBezier') continue;
    const wallBounds = pathBounds(record.path);
    const distance = rectangleGap(strokeBounds, wallBounds);
    if (distance > radius + (record.dimensions?.thickness ?? 0) / 2) continue;
    found.push({ record, distance, tipDistance: rectangleGap(tipBounds, wallBounds) });
  }
  // A stroke that reaches two walls touches both rectangles equally; the one the
  // pointer has got to is the one worth drafting, and the ids settle the rest.
  return found.sort((left, right) => (left.distance - right.distance)
    || (left.tipDistance - right.tipDistance)
    || left.record.id.localeCompare(right.record.id, undefined, { numeric: true }));
}
