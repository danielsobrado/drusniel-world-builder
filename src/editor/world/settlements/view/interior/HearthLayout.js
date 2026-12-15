export const JOIST_DROP = 0.2;
export const CHIMNEY_DEPTH = 0.52;
export const MANTEL_TOP = 1.62;

const MARGIN = 0.025;
const FACE_GAP = 0.006;
const MIN_SCALE = 0.35;
const ANTLERS = { below: 0.2, above: 0.66 };
const PLAQUE = { below: 0.46, above: 0.46 };

/** Fit the entire silhouette between the central lintel and the first ceiling beam. */
export function hearthOrnament({ back, ceiling }, x, trophy) {
  const { below, above } = trophy ? ANTLERS : PLAQUE;
  const bottom = MANTEL_TOP + MARGIN;
  const space = ceiling - JOIST_DROP - MARGIN - bottom;
  const scale = Math.min(1, space / (below + above));
  if (scale < MIN_SCALE) return null;
  const y = bottom + below * scale;
  const z = back + CHIMNEY_DEPTH + FACE_GAP;
  return trophy ? { type: 'trophy', x, y, z, scale } : { type: 'shield', x, y, z, scale, facing: [0, 1] };
}
