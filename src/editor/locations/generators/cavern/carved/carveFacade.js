import { ORNAMENTS } from './ornaments.js';

/** Plain rock left over the topmost storey, metres. */
const BROW = 0.7;
/** Doors are cut deeper than windows. */
const DOOR_DEEPER = 1.3;
const UNLIT = Object.freeze({ material: 'carved', shade: 0.1, head: 0.1 }), DOOR = Object.freeze({ material: 'door', shade: 1, head: 0.6 }),
  LIT = Object.freeze({ material: 'window', shade: 1, head: 0.3 });

/** Metres into the rock the deepest opening of a style reaches. */
export const deepestCut = ({ depth }) => depth * DOOR_DEEPER;

const oddNear = (value) => Math.max(1, Math.round((value - 1) / 2) * 2 + 1);

/**
 * Divides a face into storeys and bays and cuts them: the door in the middle of the lowest, windows and blind
 * niches round and above it, then the marks of the people who live there.
 *
 * @param {import('./CarvedSkin.js').CarvedSkin} skin
 * @param {{ width: number, height: number, closed?: boolean }} face `closed`: it runs all the way round its host
 * @param {object} style `carving` of a city's params (config/instanced-locations.yaml)
 * @param {() => number} random
 * @returns {{ storey: number, storeys: number, bay: number, bays: number, door: number[] }} how the face was divided
 */
export function carveFacade(skin, { width, height, closed = false }, style, random) {
  const bays = oddNear(width / style.bay), bay = width / bays;
  const storeys = Math.max(1, Math.round((height - BROW) / style.storey)), storey = (height - BROW) / storeys;
  const fit = ([w, h], frames) => [Math.min(w, bay - (frames * style.step + 0.12) * 2), Math.min(h, storey - frames * style.step - 0.35)];
  const shadeAt = (v) => 1.06 - 0.2 * v / height;
  const face = { width, height, closed, storey, storeys, bay, bays, door: fit(style.door, style.frames) };

  for (let level = 0; level < storeys; level += 1) {
    for (let index = 0; index < bays; index += 1) {
      const from = [-width / 2 + bay * index, storey * level], to = [from[0] + bay, from[1] + storey];
      const isDoor = level === 0 && index === (bays - 1) / 2;
      if (!isDoor && random() < style.plain) {
        skin.plain(from, to, shadeAt);
        continue;
      }
      const frames = isDoor ? style.frames : Math.max(1, style.frames - 1);
      const [w, h] = isDoor ? face.door : fit(style.window, frames);
      // At street level people look in: windows there are higher and smaller.
      const low = level === 0 && !isDoor, tall = low ? h * 0.62 : h;
      const foot = isDoor ? 0 : low ? storey - tall - frames * style.step - 0.3 : Math.max(0.32, (storey - tall) * 0.5);
      skin.bay(from, to, { shape: style.opening, width: w, height: tall, foot, frames, step: style.step, depth: isDoor ? deepestCut(style) : style.depth }, shadeAt,
        isDoor ? DOOR : random() < style.lit ? LIT : UNLIT);
    }
  }
  skin.plain([-width / 2, storey * storeys], [width / 2, height], shadeAt, bays * 2);
  for (const name of style.ornaments) ORNAMENTS[name](skin, face, random);
  return face;
}
