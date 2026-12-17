/**
 * The shapes a people cuts its doors and windows in, one to a city's faction. Each is the upper edge of the
 * opening from its left foot to its right one, as [across, up] shares of its width and height.
 */
const HEADS = Object.freeze({
  // Straight jambs, then two long arcs to a point.
  lancet: [[-0.5, 0], [-0.5, 0.56], [-0.46, 0.68], [-0.36, 0.8], [-0.2, 0.91], [0, 1]],
  // Narrow at its foot, swelling like a cocoon, closing to a soft point.
  cocoon: [[-0.3, 0], [-0.42, 0.18], [-0.5, 0.42], [-0.48, 0.62], [-0.37, 0.8], [-0.2, 0.93], [0, 1]],
  // Square and narrow under a plain sloped head.
  slit: [[-0.5, 0], [-0.5, 0.84], [-0.3, 1], [0, 1]],
  // A full arch drawn up to a fine tip.
  // Stout: a wide foot, jambs leaning together, the corners cut off under a flat lintel.
  keyed: [[-0.5, 0], [-0.45, 0.8], [-0.27, 1], [0, 1]],
  // Square, its head closed in two corbelled steps.
  stepped: [[-0.5, 0], [-0.5, 0.74], [-0.36, 0.74], [-0.36, 0.88], [-0.21, 0.88], [-0.21, 1], [0, 1]],
  // Plain and square, with its corners knocked off.
  squared: [[-0.5, 0], [-0.5, 0.9], [-0.4, 1], [0, 1]],
  ogee: [[-0.5, 0], [-0.5, 0.48], [-0.47, 0.62], [-0.37, 0.74], [-0.2, 0.83], [-0.08, 0.9], [0, 1]],
});

export const OPENING_SHAPES = Object.freeze(Object.keys(HEADS));

/** The outline of an opening standing at `foot`, counter-clockwise from its right foot, `[u, v]` from its middle. */
export function openingOutline(shape, width, height, foot) {
  const left = HEADS[shape].map(([across, up]) => [across * width, foot + up * height]);
  const right = left.slice(0, -1).map(([u, v]) => [-u, v]);
  return [...right, left.at(-1), ...left.slice(0, -1).reverse()];
}
