/** Half the width of the way into a cave, and of its chamber, that a beast keeps to; and how near its mouth it has to be to turn in or out. */
const WAY = 0.8, CHAMBER = 1.7, AT_MOUTH = 1.1;

/** Whether a spot is inside a cave `{ chamber, mouth }` or on the way into it. */
export function inBurrow({ chamber, mouth }, x, z) {
  if (Math.hypot(x - chamber.x, z - chamber.z) < CHAMBER) return true;
  const dx = mouth.x - chamber.x, dz = mouth.z - chamber.z, t = Math.min(1, Math.max(0, ((x - chamber.x) * dx + (z - chamber.z) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - chamber.x - dx * t, z - chamber.z - dz * t) < WAY;
}

/** Where to go first to reach `goal`: its cave is left and entered by the mouth only. */
export function wayTo(burrow, at, goal) {
  if (!burrow || inBurrow(burrow, at.x, at.z) === inBurrow(burrow, goal.x, goal.z) || Math.hypot(at.x - burrow.mouth.x, at.z - burrow.mouth.z) < AT_MOUTH) return goal;
  return burrow.mouth;
}
