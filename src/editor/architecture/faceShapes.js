/**
 * Shapes on the face of a building, `u` metres along it and `v` up: a box `{ box: [u0, v0, u1, v1] }`, or a band
 * along a line `{ line: [[u, v], …], half }`, `half` metres to either side.
 */
const toBox = ([u, v], [u0, v0, u1, v1]) => Math.hypot(Math.max(u0 - u, 0, u - u1), Math.max(v0 - v, 0, v - v1));

const toSegment = ([u, v], [au, av], [bu, bv]) => {
  const du = bu - au, dv = bv - av, t = Math.max(0, Math.min(1, ((u - au) * du + (v - av) * dv) / (du * du + dv * dv || 1)));
  return Math.hypot(u - au - du * t, v - av - dv * t);
};

/** Whether a segment passes through a box (slab test). */
function crosses([au, av], [bu, bv], [u0, v0, u1, v1]) {
  let from = 0, to = 1;
  for (const [a, b, low, high] of [[au, bu, u0, u1], [av, bv, v0, v1]]) {
    const run = b - a;
    if (Math.abs(run) < 1e-9) { if (a < low || a > high) return false; continue; }
    const [near, far] = run > 0 ? [(low - a) / run, (high - a) / run] : [(high - a) / run, (low - a) / run];
    from = Math.max(from, near); to = Math.min(to, far);
    if (from > to) return false;
  }
  return true;
}

function bandGap({ line, half }, box) {
  const [u0, v0, u1, v1] = box, corners = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  let gap = Infinity;
  for (let index = 1; index < line.length; index += 1) {
    const [a, b] = [line[index - 1], line[index]];
    if (crosses(a, b, box)) return -half;
    gap = Math.min(gap, toBox(a, box), toBox(b, box), ...corners.map(corner => toSegment(corner, a, b)));
  }
  return gap - half;
}

/** Metres between a shape and a box; below zero where they meet. */
export function gapTo(shape, box) {
  if (shape.line) return bandGap(shape, box);
  const [a0, b0, a1, b1] = shape.box, [u0, v0, u1, v1] = box;
  return Math.max(a0 - u1, u0 - a1, b0 - v1, v0 - b1);
}

/** The same shape moved along the face. */
export function along(shape, shift) {
  if (shape.line) return { ...shape, line: shape.line.map(([u, v]) => [u + shift, v]) };
  const [u0, v0, u1, v1] = shape.box;
  return { ...shape, box: [u0 + shift, v0, u1 + shift, v1] };
}
