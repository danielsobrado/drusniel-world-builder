/** Linear colours of grown buildings. Bark and wood multiply neutral sets; leaves multiply the foliage green. */
export const GROWN_PALETTE = Object.freeze({
  bark: [0.44, 0.39, 0.31],
  limb: [0.56, 0.48, 0.36],
  withy: [0.72, 0.57, 0.38],
  board: [0.98, 0.82, 0.6],
  boardDark: [0.62, 0.5, 0.35],
  daub: [1.22, 1.16, 0.98],
  clay: [0.86, 0.68, 0.5],
  stone: [0.42, 0.42, 0.39],
  soot: [0.14, 0.12, 0.11],
  linen: [0.92, 0.9, 0.8],
  blanket: [0.5, 0.62, 0.45],
  glow: [1, 1, 1],
  /** Living shingles from eave to crown, and the crown's own leaves. */
  shingles: Object.freeze([[1.2, 0.56, 1], [1.5, 0.66, 1.05], [1.9, 0.7, 1.1], [1.3, 0.62, 1.45]]),
  leaves: Object.freeze([[1.4, 0.72, 1], [1.75, 0.82, 1.05], [1.2, 0.64, 1.05], [2.2, 0.9, 1]]),
  shadowLeaf: [0.85, 0.45, 0.72],
});

export const pick = (mesh, colors) => colors[Math.min(colors.length - 1, Math.floor(mesh.random() * colors.length))];
