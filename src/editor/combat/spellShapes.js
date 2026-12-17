/**
 * Whether a spell reaches a body, from the numbers of config/combat.yaml and the context the spell was cast in
 * (createGrimoireCaster). A body is `{ position, radius, height }`, its position between its feet.
 */

/** Metres above and below the target's ground that a burst still reaches. */
const BURST_HIGH = 4;

const clamp01 = (value) => Math.min(1, Math.max(0, value));
const middleOf = ({ position: { x, y, z }, height }) => ({ x, y: y + height / 2, z });

function burst({ radius, ahead = null }, { target, caster, forward }, { position, radius: wide }) {
  const centre = ahead === null ? target : { x: caster.x + forward.x * ahead, y: caster.y, z: caster.z + forward.z * ahead };
  if (Math.abs(position.y - centre.y) > BURST_HIGH) return 0;
  const past = Math.hypot(position.x - centre.x, position.z - centre.z) - wide;
  return past > radius ? 0 : 1 - 0.5 * clamp01(past / radius);
}

function line({ width }, { origin, target }, body) {
  const middle = middleOf(body), along = { x: target.x - origin.x, y: target.y - origin.y, z: target.z - origin.z }, square = along.x ** 2 + along.y ** 2 + along.z ** 2 || 1;
  const t = clamp01(((middle.x - origin.x) * along.x + (middle.y - origin.y) * along.y + (middle.z - origin.z) * along.z) / square);
  return Math.hypot(middle.x - origin.x - along.x * t, middle.y - origin.y - along.y * t, middle.z - origin.z - along.z * t) < width + Math.max(body.radius, body.height / 2) ? 1 : 0;
}

function cone({ length, half }, { origin, direction }, body) {
  const middle = middleOf(body), x = middle.x - origin.x, y = middle.y - origin.y, z = middle.z - origin.z, far = Math.hypot(x, y, z), wide = Math.max(body.radius, body.height / 2);
  if (far - wide > length) return 0;
  if (far <= wide) return 1;
  // A body is hit by its edge, which near the hand is wide.
  const off = Math.acos(Math.min(1, Math.max(-1, (x * direction.x + y * direction.y + z * direction.z) / far))) - Math.asin(Math.min(1, wide / far));
  return off <= half * Math.PI / 180 ? 1 : 0;
}

function wall({ half, width }, { target, right }, { position, radius }) {
  const x = position.x - target.x, z = position.z - target.z, flat = Math.hypot(right.x, right.z) || 1, along = (x * right.x + z * right.z) / flat, across = (x * right.z - z * right.x) / flat;
  return Math.abs(along) < half + radius && Math.abs(across) < width + radius && Math.abs(position.y - target.y) < half ? 1 : 0;
}

export const SPELL_SHAPES = Object.freeze({ burst, line, cone, wall });

/** Share of its harm a spell does to a body: 0 where it does not reach it. */
export const reachOf = (spell, context, body) => SPELL_SHAPES[spell.shape](spell, context, body);

/** Metres along a ray to a body, or null: for aiming, with some room round it. */
export function metresToBody({ origin, direction }, body, room = 0.35) {
  const middle = middleOf(body), x = middle.x - origin.x, y = middle.y - origin.y, z = middle.z - origin.z, along = x * direction.x + y * direction.y + z * direction.z;
  if (along <= 0) return null;
  return Math.hypot(x - direction.x * along, y - direction.y * along, z - direction.z * along) < Math.max(body.radius, body.height / 2) + room ? along : null;
}
