import { boxCorners, cutBlock, STONE_FACES } from '../../../../craft/CutStone.js';

/** Stone seen from arm's length: doorsteps, altars and the base course of a room, each stone cut by hand (`craft/CutStone.js`). */

/** A stable number, 0..1, for a place in the room. */
const unitAt = (...at) => { const value = Math.sin(at.reduce((sum, part, index) => sum + part * [127.1, 311.7, 74.7, 269.5][index], 0)) * 43758.5453; return value - Math.floor(value); };

/** A hand-cut stone that fills a box; what it loses, it loses inwards. */
export function stoneBox(b, x0, x1, z0, z1, bottom, top, color, { density = 0.6, bevel = 0.02 } = {}) {
  const { points, normals } = cutBlock(boxCorners(x0, x1, bottom, top, z0, z1), Math.floor(unitAt(x0, bottom, z0, x1) * 2 ** 31), { bevel });
  b.parts?.boundary(b, true);
  for (const face of STONE_FACES) b.smoothFace(face.map((point) => points[point]), face.map((point) => normals[point]), color, density);
  b.parts?.boundary(b, false);
}

/** A stone standing `depth` proud of a wall: `at(along, y, out)` is a point of that wall, `facing` its way into the room. */
export function wallStone(b, at, facing, [from, to], [bottom, top], depth, color) {
  const cut = Math.min(0.03, (to - from) * 0.12, (top - bottom) * 0.12);
  const worn = (corner) => { const draw = unitAt(from, bottom, corner, facing[0]); return cut * (draw < 0.13 ? 2.6 : 0.5 + draw); };
  const outer = [[from, bottom], [to, bottom], [to, top], [from, top]];
  const face = outer.map(([along, y], corner) => at(along + worn(corner) * (along === from ? 1 : -1), y + worn(corner + 4) * (y === bottom ? 1 : -1), depth));
  const foot = outer.map(([along, y]) => at(along, y, 0)), forward = [facing[0], 0, facing[1]];
  b.smoothFace(face, [forward, forward, forward, forward], color, 0.9);
  outer.forEach((_, index) => {
    const next = (index + 1) % 4, [a, c, d] = [foot[index], foot[next], face[index]];
    const [u, v] = [c.map((value, axis) => value - a[axis]), d.map((value, axis) => value - a[axis])];
    const turned = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], size = Math.hypot(...turned) || 1;
    const sign = turned[0] * forward[0] + turned[2] * forward[2] < 0 ? -1 : 1, normal = turned.map((value) => value / size * sign);
    b.smoothFace([foot[index], foot[next], face[next], face[index]], [normal, normal, normal, normal], color, 0.9);
  });
}
