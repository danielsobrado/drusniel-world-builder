import { Color } from 'three/webgpu';
import { abs, clamp, dot, float, length, max, min, normalLocal, smoothstep, uniform, varying, vec3 } from 'three/tsl';
import { SIDE_PANE } from './WindowFrame.js';

const DROP = SIDE_PANE.sill + SIDE_PANE.height / 2;
/** A room's depth is not in its vertices, so the light stays inside the shallowest one with windows. */
const INSIDE = SIDE_PANE.roomDepth / 2 - 0.1;

export function validatePatchGlow({ radius, wrap, lift, core, realms }) {
  const inRange = (value, low, high) => Number.isFinite(value) && value >= low && value <= high;
  if (!inRange(radius, 0.1, 10) || !inRange(wrap, 0, 1) || !inRange(lift, 0, 1) || !inRange(core, 0, 10)) throw new Error('Invalid patch glow shape');
  for (const [realm, colour] of Object.entries(realms)) {
    if (!Array.isArray(colour) || colour.length !== 3 || !colour.every(value => inRange(value, 0, 10))) throw new Error(`Invalid patch glow for ${realm}`);
  }
}

/** The glow of one town's rooms, or null where the sun on the floor is only sun. Its materials share the colour. */
export function townGlow({ radius, wrap, lift, core, realms }, realm) {
  return Object.hasOwn(realms, realm) ? { radius, wrap, lift, core, colour: uniform(new Color(...realms[realm])) } : null;
}

/**
 * Enchanted light welling up from where the sun through a side window lands, as a
 * share of that sun. An art effect: the real bounce is far too weak to see. One light
 * moves with the sun and is worked out per vertex, so it needs no baked data and no scene light.
 * It is soft enough to pass over furniture, which does not shade it.
 *
 * @param local the vertex in its room: from the left pane, from the right pane, from the middle, above the panes' centre
 * @param side @param forward the sun along the room's width and depth @param right @param front those axes in plan
 */
export function patchGlow({ radius, wrap, lift, colour }, sun, local, side, forward, right, front) {
  const fromRight = side.greaterThan(0);
  const across = max(abs(side), 0.02);
  const floor = float(DROP).div(max(sun.y, 0.02));
  const wall = local.x.add(local.y).div(across);
  const end = float(INSIDE).div(max(abs(forward), 0.02));
  // Along the beam from the pane to the patch, a little short of the surface it lands on.
  const reach = max(min(min(floor, wall), end).sub(lift), 0);
  const to = vec3(
    fromRight.select(local.y, local.x.negate()).sub(side.mul(reach)),
    local.w.negate().sub(sun.y.mul(reach)),
    local.z.negate().sub(forward.mul(reach)),
  );
  const normal = vec3(dot(right, normalLocal.xz), normalLocal.y, dot(front, normalLocal.xz));
  const distance = max(length(to), 0.05);
  const facing = clamp(dot(normal, to).div(distance).add(wrap).div(1 + wrap), 0, 1);
  const spread = distance.div(radius);
  // The window has to face the sun, and the sun has to be up, as for the drawn patch.
  const lit = smoothstep(0.04, 0.28, abs(side)).mul(smoothstep(0, 0.1, sun.y));
  const fall = spread.mul(spread).add(1);
  return varying(colour.mul(facing.mul(lit).div(fall.mul(fall))));
}

/** How the drawn patch itself burns in the town's colour, over the plain sunlight. */
export function patchCore({ core, colour }) {
  return colour.mul(core).add(1);
}
