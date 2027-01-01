/**
 * Three faults, each told from pictures that differ in one thing only. Every detector returns patches, the worst first.
 * `rules` are the rows of `detect` in config/qa/flicker.yaml.
 */
import { patchesOf, reachOf, tilesOf } from './flicker-patches.mjs';
import { beyond, difference, excess, greater, swing, wavering } from './pixel-masks.mjs';

const patches = (measure, picture, { tile, change, share, tiles }) => {
  const cut = tilesOf(measure, picture, { size: tile, least: change });
  return patchesOf(cut, (index) => cut.share[index] >= share, { leastTiles: tiles });
};

/** What the renderer changes by itself while the clock, the camera and the world are held. */
export const restlessness = (held) => swing(held);

/** A view that changes although nothing in it may. */
export const standingFlicker = (held, rules) => patches(swing(held), held[0], rules);

const changeFrom = (picture, others) => others.map((other) => difference(picture, other)).reduce(greater);

function countIn(measure, { width }, patch, least) {
  let count = 0;
  for (let y = patch.y; y < patch.y + patch.height; y += 1) for (let x = patch.x; x < patch.x + patch.width; x += 1) if (measure[y * width + x] >= least) count += 1;
  return count;
}

/**
 * Surfaces that share a plane. Slides too small to see make them trade places over whole patches, but may also tip a pixel of
 * an edge or a fine pattern. Another near plane alone rounds depth anew and moves nothing at all, so a patch counts only where
 * that changes pixels too.
 */
export function depthFights({ held, nudged, stirred }, rules) {
  const noise = restlessness(held), proof = beyond(nudged.map(([a, b]) => difference(a, b)).reduce(greater), noise);
  const change = greater(beyond(changeFrom(held[0], stirred), noise), proof);
  return patches(change, held[0], rules).filter((patch) => countIn(proof, held[0], patch, rules.change) >= rules.proof);
}

/** Detail finer than a pixel: colours that come and go while the camera's picture slides by one pixel. */
export const crawling = ({ held, slid }, rules) => patches(beyond(wavering([held[0], ...slid]), restlessness(held)), held[0], rules);

/**
 * Things that appear, vanish or swap in one frame of a walk. A frame is compared with the surroundings of the one before, so
 * ordinary movement stays small; what moves by itself keeps its place and its neighbours busy for many frames, and a pop is over in one.
 * Feed the frames in order; `push` returns the patches of a pop as soon as the frames after it prove that it was one.
 */
export class PopWatch {
  constructor(rules) {
    this.rules = rules;
    this.frames = [];
  }

  /** @param {{ width: number, height: number, data: Uint8Array }} picture @param {object} [note] kept with the frame; `skip` marks a jump of the camera itself */
  push(picture, note = {}) {
    const { radius, tile, change, window, reach } = this.rules, last = this.frames.at(-1);
    const within = { radius, least: change };
    const moved = last && !note.skip ? greater(excess(picture, last.picture, within), excess(last.picture, picture, within)) : null;
    const tiles = moved && tilesOf(moved, picture, { size: tile, least: change });
    this.frames.push({ picture, note, tiles, busy: tiles && reachOf(tiles, reach) });
    if (this.frames.length > window * 2 + 1) this.frames.shift();
    return this.frames.length === window * 2 + 1 ? this.#judge() : null;
  }

  #judge() {
    const { window, share, calm, tiles: leastTiles, edge, whole } = this.rules, { frames } = this;
    const { tiles, picture, note } = frames[window], others = frames.filter((frame, index) => index !== window && frame.tiles);
    if (!tiles || others.length < window) return null;
    const { columns, rows } = tiles, inside = (index) => index % columns >= edge && index % columns < columns - edge
      && Math.floor(index / columns) >= edge && Math.floor(index / columns) < rows - edge;
    const busy = (index) => inside(index) && tiles.share[index] >= share
      && others.every((frame) => frame.busy[index] * calm < tiles.share[index]);
    const found = patchesOf(tiles, busy, { leastTiles });
    if (!found.length) return null;
    const covered = found.reduce((sum, patch) => sum + patch.tiles, 0) / tiles.share.length;
    return { patches: found, before: frames[window - 1].picture, after: picture, note, whole: covered >= whole };
  }
}
