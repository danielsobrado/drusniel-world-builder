import { lungeAt } from '../combat/swing.js';
import { MOOD } from './instinct.js';

/** How far legs swing at a walk and, beyond that, at a run, in radians. */
const WALK = 0.42, RUN = 0.4;
/** Height of a trot and of a hop, in shares of the back's. */
const TROT = 0.035, HOP = 0.45;
/** Radians under the level that a head is held at to graze, and how long a mouthful and a look round take together. */
const GRAZE = 0.7, MEAL = 9;

const ease = (value) => { const t = Math.min(1, Math.max(0, value)); return t * t * (3 - 2 * t); };

/**
 * The pose of an animal: how high it is off the ground, and how far each pair of legs is forward and the head up.
 * @param {{ plan: object, gait: string }} species
 * @param {{ phase: number, stride: number, haste: number, mood: string, seconds: number, swing?: number }} state `stride` and `haste` 0..1: whether it goes, and whether it runs
 * @returns {{ rise: number, reach: number, limbs: number[] }} `reach`: how far forward it throws itself
 */
export function beastPose({ plan, gait }, { phase, stride, haste, mood, seconds, swing: round }) {
  const swing = (WALK + RUN * haste) * stride, still = 1 - stride, neck = (plan.neck?.[1] ?? 0) * Math.PI / 180;
  let legs = [Math.sin(phase) * swing, -Math.sin(phase) * swing], rise = Math.abs(Math.cos(phase)) * TROT * stride;
  if (gait === 'hop') { legs = [Math.cos(phase) * swing, Math.cos(phase) * swing]; rise = Math.max(0, Math.sin(phase)) * HOP * stride * (0.4 + 0.6 * haste); }
  if (gait === 'scuttle') { legs = legs.map((angle) => angle * 0.7); rise = 0; }

  let head = Math.sin(seconds * 0.9) * 0.1;
  const lunge = mood === MOOD.menace ? lungeAt(round) : 0;
  if (mood === MOOD.menace) { head = 0.1 - lunge * 0.45; legs = [lunge * 0.3, lunge * 0.3]; }
  else if (mood === MOOD.calm && plan.neck) {
    const meal = (seconds / MEAL) % 1;
    head -= (neck + GRAZE) * ease(Math.min(meal * 6, (0.72 - meal) * 6)) * still;
  }
  // Runners stretch their necks.
  head -= neck * 0.5 * haste * stride;
  return { rise: rise * plan.back, reach: lunge * plan.long * 0.28, limbs: [...legs, head] };
}
