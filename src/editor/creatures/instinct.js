/** What somebody living is about: their own day, running from a person, coming at one, standing over one, or going back home. */
export const MOOD = Object.freeze({ calm: 'calm', flee: 'flee', chase: 'chase', menace: 'menace', home: 'home' });

/** Once it runs or hunts it does so until the person is this many times as far as it first noticed them. */
const CALMED = Object.freeze({ shy: 2.2, calm: 1.6, fierce: 1.5 });
/** How much further than its reach a person may step back before it has to come after them again. */
const STEP_BACK = 1.4;

/**
 * The next mood of an animal, or of anybody who lets no one near.
 *
 * @param {string} mood the last one
 * @param {{ temper: 'shy'|'calm'|'fierce', notice: number, leash?: number, reach?: number, wander: number }} nature in metres (config/wildlife.yaml)
 * @param {{ person: number, personFromHome: number, fromHome: number }} metres to the nearest person, `Infinity` if there is none
 */
export function instinct(mood, { temper, notice, leash, reach, wander }, { person, personFromHome, fromHome }) {
  const roused = mood === MOOD.flee || mood === MOOD.chase || mood === MOOD.menace, near = person < notice * (roused ? CALMED[temper] : 1);
  if (temper !== 'fierce') return near ? MOOD.flee : MOOD.calm;
  if (near && personFromHome < leash) return person < reach * (mood === MOOD.menace ? STEP_BACK : 1) ? MOOD.menace : MOOD.chase;
  return (roused || mood === MOOD.home) && fromHome > wander ? MOOD.home : MOOD.calm;
}

/** Turns tried, one after another, where the straight way is shut; and how often a way is looked for, in seconds. */
const TURNS = Object.freeze([0, 0.5, 1.1, 1.6, 2.1, 2.7]), LOOKS = 0.25;
/** Metres looked ahead, besides what a quarter of a second takes. */
const AHEAD = 0.8, TURN_RATE = 7;

/**
 * Moves `mover` (`x`, `z`, `yaw`, and what it keeps of its way) towards `goal` round what stands between, without leaving
 * ground it can stand on.
 * @returns {number} metres gone
 */
export function goTowards(mover, goal, speed, seconds, canStand) {
  const left = Math.hypot(goal.x - mover.x, goal.z - mover.z);
  if (left < 1e-3) return 0;
  const gone = Math.min(left, speed * seconds);
  mover.look = (mover.look ?? 0) - seconds;
  if (mover.look <= 0 || mover.goal !== goal) {
    const straight = Math.atan2(goal.x - mover.x, goal.z - mover.z), ahead = Math.min(left, AHEAD + speed * LOOKS);
    // Whoever has begun to go round by one side keeps to it.
    const side = mover.side ?? 1, turn = TURNS.flatMap((angle) => [angle * side, -angle * side]).find((angle) => [gone, ahead / 2, ahead].every((metres) => canStand(mover.x + Math.sin(straight + angle) * metres, mover.z + Math.cos(straight + angle) * metres)));
    Object.assign(mover, { look: LOOKS, goal, side: turn ? Math.sign(turn) : side, heading: turn === undefined ? null : straight + turn });
  }
  if (mover.heading === null) return 0;
  turnTo(mover, mover.heading, seconds);
  const x = mover.x + Math.sin(mover.heading) * gone, z = mover.z + Math.cos(mover.heading) * gone;
  if (!canStand(x, z)) { mover.look = 0; return 0; }
  Object.assign(mover, { x, z });
  return gone;
}

/** Turns `mover.yaw` towards a heading, as fast as a body turns. */
export function turnTo(mover, heading, seconds) {
  const turn = heading - mover.yaw;
  mover.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, TURN_RATE * seconds);
}
