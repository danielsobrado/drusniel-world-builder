/**
 * Plan geometry of a skylit hold: a convex outline whose edges are the walls of the cut. Each wall is looked at from
 * inside it: `along` runs to the right of its middle, `out` into the rock.
 */

/** The walls of an outline given as `[x, z]` corners in order; `sheer` names those that do not step back. */
export function wallsOf(corners, sheer = []) {
  const centre = corners.reduce(([x, z], corner) => [x + corner[0] / corners.length, z + corner[1] / corners.length], [0, 0]);
  return corners.map((from, index) => {
    const to = corners[(index + 1) % corners.length], dx = to[0] - from[0], dz = to[1] - from[1], length = Math.hypot(dx, dz);
    const middle = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
    let normal = [dz / length, -dx / length];
    if ((middle[0] - centre[0]) * normal[0] + (middle[1] - centre[1]) * normal[1] < 0) normal = normal.map((axis) => -axis);
    return { index, middle, normal, axis: [-normal[1], normal[0]], length, yaw: Math.atan2(-normal[0], -normal[1]), sheer: sheer.includes(index) };
  });
}

/** Metres a point is inside the cut where its walls stand back by `back` metres (the sheer ones never do); negative in the rock. */
export function depthIn(walls, back, x, z) {
  let depth = Infinity;
  for (const { middle, normal, sheer } of walls) {
    depth = Math.min(depth, (sheer ? 0 : back) - (x - middle[0]) * normal[0] - (z - middle[1]) * normal[1]);
  }
  return depth;
}

/** The same walls moved back: each with its own middle and length between its neighbours. */
export function movedBack(walls, back) {
  const lines = walls.map(({ middle, normal, sheer }) => ({ normal, at: middle[0] * normal[0] + middle[1] * normal[1] + (sheer ? 0 : back) }));
  const meet = (a, b) => {
    const det = a.normal[0] * b.normal[1] - a.normal[1] * b.normal[0];
    return [(a.at * b.normal[1] - b.at * a.normal[1]) / det, (a.normal[0] * b.at - b.normal[0] * a.at) / det];
  };
  return wallsOf(lines.map((line, index) => meet(lines.at(index - 1), line)), walls.filter(({ sheer }) => sheer).map(({ index }) => index));
}

/** A point on a wall, at height `y`. */
export const onWall = ({ middle, axis, normal }, along, out, y) => ({ x: middle[0] + axis[0] * along + normal[0] * out, y, z: middle[1] + axis[1] * along + normal[1] * out });

/** Where along a wall a point of the plan lies. */
export const alongOf = ({ middle, axis }, { x, z }) => (x - middle[0]) * axis[0] + (z - middle[1]) * axis[1];
