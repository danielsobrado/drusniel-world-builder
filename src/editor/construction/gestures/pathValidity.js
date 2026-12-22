import { findCubicBezierSelfIntersections } from '../curve/CubicBezierPath.js';

/** True while a wall path never crosses itself. */
export function isSimplePath(path) {
  return findCubicBezierSelfIntersections(path).length === 0;
}

export function assertSimplePath(path) {
  if (!isSimplePath(path)) {
    throw new Error('Construction paths cannot intersect themselves.');
  }
}
