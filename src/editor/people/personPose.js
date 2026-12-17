/** How far legs and arms swing in walking, radians, and how far the body rises, in shares of a person's height. */
const LEGS = 0.5, ARMS = 0.42, RISE = 0.02;
/** Arms held at work, right then left, and how far they move about that and how often in a second. */
const GESTURES = Object.freeze({
  hammer: { hold: [0.7, 0.5], move: 1.3, pace: 1.1, strike: true },
  tend: { hold: [0.6, 0.6], move: 0.28, pace: 0.31 },
  pray: { hold: [0.95, 0.95], move: 0.08, pace: 0.12 },
  menace: { hold: [1.5, 0.7], move: 0.45, pace: 0.9 },
  watch: { hold: [0.12, 0.1], move: 0.03, pace: 0.1 },
});
const IDLE = { hold: [0, 0], move: 0.05, pace: 0.16 };

/**
 * The pose of a person who walks (`stride` 0..1, at `phase` of their steps) or works.
 * @returns {{ rise: number, limbs: number[] }} how far they rise, and the left leg and both arms forward
 */
export function personPose({ phase, stride, working, gesture, seconds }) {
  const { hold, move, pace, strike } = (working && GESTURES[gesture]) || IDLE, beat = seconds * pace, swing = Math.sin(phase) * stride, still = 1 - stride;
  // A blow falls faster than the hammer rises.
  const moved = strike ? move * (1 - Math.abs((beat % 1) * 2 - 1) ** 3) : Math.sin(beat * Math.PI * 2) * move;
  return {
    rise: Math.abs(Math.cos(phase)) * RISE * stride,
    limbs: [swing * LEGS, -swing * ARMS + (hold[0] + moved) * still, swing * ARMS + (hold[1] + (strike ? 0 : moved)) * still],
  };
}
