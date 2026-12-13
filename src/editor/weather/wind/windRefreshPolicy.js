const DIRECTION_DELTA_DEGREES = 2;
const INTENSITY_DELTA = 0.05;
const GUST_SHAPE_DELTA = 0.01;
const FULL_TURN = 360;

function angularDistance(a, b) {
  const delta = Math.abs(a - b) % FULL_TURN;
  return Math.min(delta, FULL_TURN - delta);
}

/** Compare with the last published field, not the preceding frame. */
export function windRefreshRequired(current, published) {
  return !published
    || angularDistance(current.directionDegrees, published.directionDegrees) > DIRECTION_DELTA_DEGREES
    || Math.abs(current.intensity - published.intensity) > INTENSITY_DELTA
    || Math.abs(current.gustThreshold - published.gustThreshold) > GUST_SHAPE_DELTA
    || Math.abs(current.gustPeak - published.gustPeak) > GUST_SHAPE_DELTA
    || current.fixedTime !== published.fixedTime
    || (current.fixedTime && current.time !== published.time);
}
