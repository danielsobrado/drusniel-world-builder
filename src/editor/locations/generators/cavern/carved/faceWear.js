import { valueNoise3 } from '../../../gen/noise.js';
import { wander } from '../../../gen/wear.js';

/** How far a cut face strays from true along it, up it and into it, metres. */
const STRAY = Object.freeze([0.06, 0.05, 0.1]);
/** What stands proud has broken away here and there: from what share of the noise on, and at most how much of it, metres. */
const BROKEN = 0.6, BREAK = 0.13;
/** Height the wet rises to, length of a stain below a sill, and where hands have rubbed the rock by a door. */
const DAMP = 0.7, STAIN = 1.3, HANDS = Object.freeze([0.7, 1.6]);

const smooth = (low, high, value) => { const t = Math.max(0, Math.min(1, (value - low) / (high - low))); return t * t * (3 - 2 * t); };

/**
 * The wear of one carved face, in the face's own measures: where each of its points has gone and how dark it is.
 * @param {(u: number, v: number, d: number) => {x: number, y: number, z: number}} host the noise is taken in the world, so a face that runs round meets itself
 * @param {{ u: number, v: number, width: number, door?: boolean }[]} openings their feet
 * @param {number} seed
 */
export function faceWear(host, openings, seed) {
  return ([u, v, d]) => {
    const { x, y, z } = host(u, v, d), at = [x, y, z], [along, up, into] = wander(at, 0.95, seed);
    const proud = d < -0.04 ? Math.min(BREAK, -d * 0.6) * smooth(BROKEN, 0.85, valueNoise3(x * 1.7, y * 1.7, z * 1.7, seed + 5)) : 0;
    const wet = valueNoise3(x * 1.3, y * 0.4, z * 1.3, seed + 9);
    let tone = 0.84 + 0.3 * valueNoise3(x * 0.8, y * 0.8, z * 0.8, seed + 11);
    tone *= 1 - 0.34 * Math.exp(-Math.max(0, v) / DAMP) * (0.4 + wet * 0.6);
    tone *= 1 - 0.3 * smooth(0.55, 0.85, valueNoise3(x * 2.4, y * 0.22, z * 2.4, seed + 13));
    for (const { u: middle, v: foot, width, door } of openings) {
      const aside = Math.abs(u - middle) - width / 2;
      if (door) tone *= aside > -0.1 && aside < 0.35 && v > HANDS[0] && v < HANDS[1] ? 1.18 : 1;
      else if (v < foot && foot - v < STAIN && aside < 0.1) tone *= 0.66 + 0.34 * (foot - v) / STAIN;
    }
    return { at: [u + along * STRAY[0], v + (v > 0.05 ? up * STRAY[1] : 0), d + into * STRAY[2] + proud], tone };
  };
}
