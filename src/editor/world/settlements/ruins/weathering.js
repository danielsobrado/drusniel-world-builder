import { scaled } from '../grown/GrownMesh.js';

/**
 * What time does to a built wall: its courses settle out of true, its stones lose corners and faces, and wet, wind
 * and run-off colour it. Only looks: nothing here moves a stone far enough to matter to a walker.
 */

/** How far a wall has settled and leant out of true, metres. */
const SAG = 0.045, LEAN = 0.04;
/** Metres from one dip to the next, the slow one and the quick one: both long against a stone, so that courses stay closed. */
const WAVES = [9, 4.5];
/** Share of stones that have lost a corner, or their whole face, and how deep a lost face goes. */
const CHIPPED = 0.42, LOST = 0.03;
export const LOST_DEPTH = 0.17;
/** Height the wet rises to, and the length of a stain below a sill. */
const DAMP = 0.9, STAIN = 2;

const TURN = Math.PI * 2;

/** A wall's host with its courses settled: waves along it that meet themselves on a round one. */
export function settled({ host, length }, random) {
  const [a, b, c, d] = Array.from({ length: 4 }, () => random() * TURN), [slow, quick] = WAVES.map((wave) => TURN * Math.max(1, Math.round(length / wave)) / length);
  return {
    ...host,
    at: (u, v, depth) => host.at(u, v + (v > 0 ? SAG * (Math.sin(slow * u + a) * 0.6 + Math.sin(quick * u + b) * 0.4) * Math.min(1, v / 2) : 0),
      depth + LEAN * (Math.sin(slow * u + v * 0.5 + c) * 0.6 + Math.sin(quick * u - v * 0.8 + d) * 0.4)),
  };
}

/** The corner a stone has lost, as `{ corner, cut }` (hewn), or undefined; `size` in metres, `share` of stones that lost one. */
export function chipOf(random, [wide, high], share = CHIPPED) {
  if (random() > share) return undefined;
  const reach = 0.05 + random() ** 2 * 0.16;
  return { corner: Math.floor(random() * 4), cut: [Math.min(0.45, reach / wide), Math.min(0.5, reach * (0.5 + random() * 0.7) / high)] };
}

export const hasLostFace = (random) => random() < LOST;

/** A stone's colour after the weather: `u`, `v` its middle on the wall. No two stones came from quite the same bed. */
export function weathered(color, { top, openings }, u, v, random) {
  const warm = (random() - 0.5) * 0.12, below = top(u) - v;
  let tone = 0.74 + 0.26 * Math.min(1, Math.max(0, v / DAMP + random() * 0.35));
  if (below < 0.9) tone *= 1.1 + random() * 0.14;
  for (const { kind, u: at, v: sill, width } of openings) {
    if (kind === 'window' && v < sill && sill - v < STAIN && Math.abs(u - at) < width * 0.75 + 0.2) tone *= 0.7 + 0.3 * (sill - v) / STAIN;
  }
  return scaled([color[0] * (1 + warm), color[1], color[2] * (1 - warm)], tone);
}
