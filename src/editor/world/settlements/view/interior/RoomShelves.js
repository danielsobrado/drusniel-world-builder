import { SIDE_PANE } from './WindowFrame.js';

export const BOARD_LEVELS = Object.freeze([0.12, 0.62, 1.12, 1.62]);
export const SIDE_THICKNESS = 0.06;
export const BOARD_THICKNESS = 0.04;
export const shelfUnits = length => Math.max(1, Math.round(length / 1.15));
export const SHELF_HEIGHT = 1.7;

/** Keep the same occupied footprint. Narrow remnants join the low run below the sill. */
export function fitWindowShelves(pieces, middle) {
  const edge = SIDE_PANE.halfWidth + SIDE_PANE.height / 4;
  return pieces.flatMap(piece => {
    if (piece.type !== 'shelves' || piece.z1 <= middle - edge || piece.z0 >= middle + edge) return [piece];
    const { z0, z1, solid } = piece;
    const min = SIDE_PANE.halfWidth;
    const left = Math.min(middle - edge, z1 - min), right = Math.max(middle + edge, z0 + min);
    const start = left - z0 >= min ? left : z0;
    const end = z1 - right >= min ? right : z1;
    const run = (a, b, height) => ({ ...piece, z0: a, z1: b, height, solid: [solid[0], solid[1], a, b, height] });
    const runs = [run(start, end, SIDE_PANE.height)];
    if (start > z0) runs.unshift(run(z0, start, SHELF_HEIGHT));
    if (end < z1) runs.push(run(end, z1, SHELF_HEIGHT));
    // Splitting around a pane should not round every run up to another scanned bookcase.
    for (const run of runs) run.units = 1;
    for (let i = runs.length; i < shelfUnits(z1 - z0); i++) {
      const widest = runs.reduce((a, b) => (a.z1 - a.z0) / a.units >= (b.z1 - b.z0) / b.units ? a : b);
      widest.units++;
    }
    return runs;
  });
}
