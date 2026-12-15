/** The three opening weights and room yaw share the former float's four bytes. */
export const OPENING_RANGE = 2;
export const FULL_TURN = 2 * Math.PI;
export const OPENING = Object.freeze({ door: 0, left: 1, right: 2 });

const word = new Uint32Array(1);
const bytes = new Uint8ClampedArray(word.buffer);
const SCALE = 255 / OPENING_RANGE;

export function roomAngle(yaw) {
  const turns = yaw / FULL_TURN;
  return Math.round((turns - Math.floor(turns)) * 255);
}

export function packOpenings(door, left, right, angle) {
  if (!(door || left || right)) return 0;
  bytes[0] = door * SCALE;
  bytes[1] = left * SCALE;
  bytes[2] = right * SCALE;
  bytes[3] = angle;
  return word[0];
}

export function usesOpeningBake(role) {
  return role !== 'flame' && role !== 'sparks' && role !== 'sky' && !role.startsWith('exterior');
}
