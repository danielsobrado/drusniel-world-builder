/** The three opening weights and room yaw share the former float's four bytes. */
export const OPENING_RANGE = 2;
const FULL_TURN = 2 * Math.PI;
/** Eight bits in sky.w and the top six of tint.w keep the projected bars aligned in rotated rooms. */
const ANGLE_STEPS = 1 << 14;
export const ANGLE_STEP = FULL_TURN / ANGLE_STEPS;
export const OPENING = Object.freeze({ door: 0, left: 1, right: 2 });

const word = new Uint32Array(1);
const bytes = new Uint8ClampedArray(word.buffer);
const SCALE = 255 / OPENING_RANGE;

export function roomAngle(yaw) {
  const turns = yaw / FULL_TURN;
  return Math.round((turns - Math.floor(turns)) * ANGLE_STEPS) % ANGLE_STEPS;
}

export function packOpenings(door, left, right, angle) {
  bytes[0] = door * SCALE;
  bytes[1] = left * SCALE;
  bytes[2] = right * SCALE;
  bytes[3] = angle;
  return word[0];
}

export function usesOpeningBake(role) {
  return role !== 'flame' && role !== 'sparks' && role !== 'sky' && !role.startsWith('exterior');
}
