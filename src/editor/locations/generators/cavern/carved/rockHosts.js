/**
 * Where a carved face lies. A host maps a point of the face to the cavern: `u` metres to the right of its
 * middle as one stands before it, `v` metres up from its foot, and `d` metres into the rock (negative stands
 * proud of it). `yaw` is the way the face looks.
 */

/** A flat face whose foot is at `at`, leaning back `batter` metres for each metre up. */
export function cliffHost(at, yaw, { batter = 0 } = {}) {
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  return (u, v, d) => {
    const back = d + v * batter;
    return { x: at.x + cos * u - sin * back, y: at.y + v, z: at.z - sin * u - cos * back };
  };
}

/** A round face about `at`; `radiusAt(v)` is its radius `v` metres up, and `u` is measured at its foot. */
export function columnHost(at, yaw, radiusAt) {
  const girth = radiusAt(0);
  return (u, v, d) => {
    const angle = yaw + u / girth, radius = radiusAt(v) - d;
    return { x: at.x + Math.sin(angle) * radius, y: at.y + v, z: at.z + Math.cos(angle) * radius };
  };
}
