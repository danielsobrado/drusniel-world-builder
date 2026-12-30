/**
 * The ground under something that is built elsewhere. A function cannot be posted to a worker, so the caller's sampler
 * is read into a grid first, a little each frame, and read back between its samples on the other side.
 */

/** Milliseconds of one frame that sampling may take. */
const FRAME_BUDGET_MS = 0.75;

/**
 * A grid that covers `bounds`, not sampled yet.
 * @param {{ minX: number, maxX: number, minZ: number, maxZ: number }} bounds metres
 * @param {number} step metres between two samples
 */
export function createGroundSampling({ minX, maxX, minZ, maxZ }, step) {
  if (!(step > 0) || !(maxX >= minX) || !(maxZ >= minZ)) throw new RangeError('A ground grid needs bounds and a step above zero.');
  const columns = Math.ceil((maxX - minX) / step) + 1, rows = Math.ceil((maxZ - minZ) / step) + 1;
  return { grid: { minX, minZ, step, columns, rows, heights: new Float32Array(columns * rows) }, cursor: 0 };
}

/**
 * Samples on until the grid is full or the frame's share is spent. At least one sample a call.
 * @param {import('./contract.d.ts').GroundSampler} sampler
 * @returns {boolean} whether `sampling.grid` is complete
 */
export function advanceGroundSampling(sampling, sampler, { budgetMs = FRAME_BUDGET_MS, now = () => performance.now() } = {}) {
  const { grid: { minX, minZ, step, columns, heights } } = sampling, started = now();
  while (sampling.cursor < heights.length) {
    const column = sampling.cursor % columns, row = Math.floor(sampling.cursor / columns);
    heights[sampling.cursor] = sampler(minX + column * step, minZ + row * step)?.height ?? NaN;
    sampling.cursor += 1;
    if (now() - started >= budgetMs) break;
  }
  return sampling.cursor === heights.length;
}

/**
 * Reads a grid like the ground it was sampled from. Null outside it and where it has no ground.
 * @param {import('./contract.d.ts').GroundGrid} grid
 * @returns {import('./contract.d.ts').GroundSampler}
 */
export function groundSampler({ minX, minZ, step, columns, rows, heights }) {
  return (x, z) => {
    const across = (x - minX) / step, along = (z - minZ) / step;
    if (!(across >= 0 && along >= 0 && across <= columns - 1 && along <= rows - 1)) return null;
    const column = Math.min(Math.floor(across), Math.max(0, columns - 2)), row = Math.min(Math.floor(along), Math.max(0, rows - 2));
    const at = (dx, dz) => heights[Math.min(row + dz, rows - 1) * columns + Math.min(column + dx, columns - 1)];
    const u = across - column, v = along - row;
    // On a line of samples the next line has no say, so a gap in the ground there leaves none here.
    const near = v < 1 ? 0 : 1, far = v > 0 ? 1 : 0, left = u < 1 ? 0 : 1, right = u > 0 ? 1 : 0;
    const [a, b, c, d] = [at(left, near), at(right, near), at(left, far), at(right, far)];
    const height = (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
    if (Number.isNaN(height)) return null;
    const slopeX = ((b - a) * (1 - v) + (d - c) * v) / step, slopeZ = ((c - a) * (1 - u) + (d - b) * u) / step;
    const length = Math.hypot(slopeX, 1, slopeZ);
    return { height, normal: [-slopeX / length, 1 / length, -slopeZ / length] };
  };
}
