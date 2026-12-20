/** The cell owns loose items and flame cards even when the frame is exchanged. */
export function worktopHeights(settings) {
  return {
    table: settings?.timber?.table?.height ?? 0.78,
    counter: settings?.frame?.counter?.height ?? 1.05,
  };
}

export const STANDARD_TOPS = Object.freeze(worktopHeights());

export const ALTAR_CLOTH = 0.01;

/** What is set down on a worktop, and leaves with it. */
const SUPPORTED = new Set(['candle', 'tableware', 'writing', 'wares', 'book']);

/** Bind dependants before overlap rejection so they leave with their support. */
export function bindWorktops(pieces, heights) {
  const supports = [];
  for (const piece of pieces) {
    if (piece.type !== 'table' && piece.type !== 'counter' && piece.type !== 'altar') continue;
    piece.set ??= piece.type + ' ' + piece.x + ' ' + (piece.z ?? piece.z0);
    piece.top = piece.type === 'altar' ? piece.solid[4] + ALTAR_CLOTH : heights[piece.type];
    supports.push(piece);
  }
  for (const piece of pieces) {
    if (!SUPPORTED.has(piece.type)) continue;
    const support = supports.find(({ set, solid: [x0, x1, z0, z1] }) =>
      (piece.set === undefined || piece.set === set)
      && piece.x >= x0 && piece.x <= x1 && piece.z >= z0 && piece.z <= z1);
    if (!support) continue;
    piece.set = support.set;
    piece.y = support.top;
  }
}
