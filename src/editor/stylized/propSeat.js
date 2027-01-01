import * as THREE from 'three/webgpu';

/**
 * A lying prop's underside is read in this many slices of its length, each where this share of its points is lower: the
 * trunk then rests on the ground, and a thin branch or root under it goes into the soil instead of holding it up.
 */
const UNDERSIDE_SLICES = 16;
const UNDERSIDE_SHARE = 0.25;
/** How high above its ground line a foot still counts as one. */
const FOOT_HEIGHT = 0.03;

function* positionsOf(parts) {
  for (const { geometry } of parts) {
    const position = geometry.attributes.position;
    for (let i = 0; i < position.count; i += 1) yield [position.getX(i), position.getY(i), position.getZ(i)];
  }
}

/** The two places a prop rests on along `axis` (0 for x, 2 for z): the edge of its lower hull under the middle. */
function restingEdge(parts, axis, half) {
  const slices = Array.from({ length: UNDERSIDE_SLICES }, () => []);
  for (const point of positionsOf(parts)) {
    slices[Math.min(UNDERSIDE_SLICES - 1, Math.floor((point[axis] / half + 1) * 0.5 * UNDERSIDE_SLICES))].push(point[1]);
  }
  const underside = slices.flatMap((heights, slice) => (heights.length === 0 ? [] : [[
    ((slice + 0.5) / UNDERSIDE_SLICES * 2 - 1) * half,
    heights.sort((a, b) => a - b)[Math.floor(heights.length * UNDERSIDE_SHARE)],
  ]]));
  const hull = [];
  for (const point of underside) {
    while (hull.length > 1) {
      const [a, b] = hull.slice(-2);
      if ((b[0] - a[0]) * (point[1] - a[1]) > (b[1] - a[1]) * (point[0] - a[0])) break;
      hull.pop();
    }
    hull.push(point);
  }
  const end = hull.findIndex(([along]) => along > 0);
  return end > 0 ? [hull[end - 1], hull[end]] : null;
}

/**
 * Turns a lying prop so that what it rests on is level and at height 0. A scanned log whose trunk climbs away from its
 * root plate touches the ground with one end only, and no tilt to the slope can bring the other end down.
 */
export function layOnUnderside(parts, { halfX, halfZ }) {
  const alongX = halfX >= halfZ;
  const edge = restingEdge(parts, alongX ? 0 : 2, Math.max(halfX, halfZ));
  if (!edge) return;
  const [[from, low], [to, high]] = edge;
  const angle = Math.atan2(high - low, to - from);
  const level = alongX ? new THREE.Matrix4().makeRotationZ(-angle) : new THREE.Matrix4().makeRotationX(angle);
  level.premultiply(new THREE.Matrix4().makeTranslation(0, from * Math.sin(angle) - low * Math.cos(angle), 0));
  for (const { geometry } of parts) {
    geometry.applyMatrix4(level);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
}

/** The foot of an upright prop: how far it reaches from the middle, and how deep its rim goes below the ground line. */
export function footOf(parts) {
  const feet = [...positionsOf(parts)].filter(([, y]) => y < FOOT_HEIGHT).map(([x, y, z]) => [Math.hypot(x, z), y]);
  const reach = feet.reduce((most, [r]) => Math.max(most, r), 0);
  const depth = feet.reduce((most, [r, y]) => (r >= reach * 0.85 ? Math.max(most, -y) : most), 0);
  return Object.freeze({ reach, depth });
}

/** Metres an upright prop goes down on a slope (rise over run), so that its downhill rim still meets the ground. */
export function sinkOnSlope({ reach, depth }, slope, scale) {
  return Math.max(0, slope * reach - depth) * scale;
}
