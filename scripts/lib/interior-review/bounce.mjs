import { seeded } from '../../../src/editor/world/settlements/view/interior/RoomPlan.js';

export const CHANNELS = 6;
const BASIS = [0, 120, 240].map(turn => {
  const angle = turn * Math.PI / 180;
  return [Math.sqrt(2 / 3) * Math.cos(angle), Math.sqrt(2 / 3) * Math.sin(angle), Math.sqrt(1 / 3)];
});

function frame([x, y, z]) {
  const sign = z >= 0 ? 1 : -1, a = -1 / (sign + z), b = x * y * a;
  return [[1 + sign * x * x * a, sign * b, -sign * x], [b, sign + y * y * a, -y], [x, y, z]];
}
const turn = (axes, v) => [0, 1, 2].map(k => axes[0][k] * v[0] + axes[1][k] * v[1] + axes[2][k] * v[2]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Twice the area of the triangles up to and including each. */
function runningArea({ positions, indices }) {
  const corner = (t, k) => positions.slice(indices[t * 3 + k] * 3, indices[t * 3 + k] * 3 + 3);
  const totals = [];
  let total = 0;
  for (let t = 0; t < indices.length / 3; t++) {
    const [a, b, c] = [corner(t, 0), corner(t, 1), corner(t, 2)];
    const u = b.map((v, k) => v - a[k]), v = c.map((w, k) => w - a[k]);
    total += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
    totals.push(total);
  }
  return totals;
}

/** Square metres of everything light can fall on. */
export const surfaceArea = surfaces => runningArea(surfaces).at(-1) / 2;

/** Points spread over a room by area, each with a normal tilted like a texture's. */
export function receivers({ positions, normals, indices }, count, tilt, seed) {
  const random = seeded(seed);
  const totals = runningArea({ positions, indices }), total = totals.at(-1);
  return Array.from({ length: count }, () => {
    const pick = random() * total;
    const t = totals.findIndex(value => value >= pick);
    let [u, v] = [random(), random()];
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    const weights = [1 - u - v, u, v];
    const vertices = [0, 1, 2].map(k => indices[t * 3 + k]);
    const point = [0, 1, 2].map(axis => vertices.reduce((sum, vertex, k) => sum + positions[vertex * 3 + axis] * weights[k], 0));
    const n = normals.slice(vertices[0] * 3, vertices[0] * 3 + 3);
    const angle = random() * 2 * Math.PI, off = tilt * Math.PI / 180;
    const tilted = turn(frame(n), [Math.sin(off) * Math.cos(angle), Math.sin(off) * Math.sin(angle), Math.cos(off)]);
    return { point, n, tilted, vertices, weights };
  });
}

/** What the screen shows of something stored per vertex. */
export function interpolated({ positions, normals }, { vertices, weights }, at) {
  const out = new Array(CHANNELS).fill(0);
  vertices.forEach((vertex, k) => {
    const light = at(positions.slice(vertex * 3, vertex * 3 + 3), normals.slice(vertex * 3, vertex * 3 + 3));
    for (let c = 0; c < CHANNELS; c++) out[c] += light[c] * weights[k];
  });
  return out;
}

/** Three gathers per vertex along a fixed basis round its normal, weighted toward the texture normal. */
export function directional(gather, tilted) {
  return (point, n) => {
    const axes = frame(n);
    const out = new Array(CHANNELS).fill(0);
    let total = 0;
    for (const direction of BASIS) {
      const d = turn(axes, direction), weight = Math.max(0, dot(d, tilted)) ** 2;
      const light = gather(point, d);
      total += weight;
      for (let c = 0; c < CHANNELS; c++) out[c] += light[c] * weight;
    }
    // A round piece's neighbouring vertex can face away from this receiver altogether.
    return total ? out.map(value => value / total) : gather(point, n);
  };
}

/** A room-local grid of ambient cubes, interpolated without probes that stand inside furniture. */
export function probeGrid(bounce, shell, floor, height, [nx, ny, nz]) {
  const low = [shell.x0, floor, shell.back], size = [shell.x1 - shell.x0, height, shell.inner - shell.back], counts = [nx, ny, nz];
  const { tracer, normals, indices } = bounce;
  const axes = [0, 1, 2].flatMap(axis => [1, -1].map(sign => [0, 1, 2].map(k => (k === axis ? sign : 0))));
  const inside = p => axes.filter(d => {
    if (!tracer.cast(...p, ...d)) return false;
    const at = indices[tracer.triangle * 3] * 3;
    return dot(normals.slice(at, at + 3), d) > 0;
  }).length >= 3;
  const probes = Array.from({ length: nx * ny * nz }, (_, i) => {
    const cell = [i % nx, Math.floor(i / nx) % ny, Math.floor(i / nx / ny)];
    const p = cell.map((c, k) => low[k] + size[k] * (c + 0.5) / counts[k]);
    return inside(p) ? null : { p, cube: axes.map(d => bounce.gather(p, d)) };
  });
  return (point, n) => {
    const out = new Array(CHANNELS).fill(0);
    const place = point.map((value, k) => Math.min(counts[k] - 1, Math.max(0, (value - low[k]) / size[k] * counts[k] - 0.5)));
    const base = place.map((value, k) => Math.min(counts[k] - 2, Math.floor(value)));
    let total = 0;
    for (let i = 0; i < 8; i++) {
      const step = [i & 1, i >> 1 & 1, i >> 2 & 1], cell = base.map((b, k) => b + step[k]);
      const probe = probes[cell[0] + nx * (cell[1] + ny * cell[2])];
      if (!probe) continue;
      const to = probe.p.map((value, k) => value - point[k]);
      const facing = (dot(to, n) / (Math.hypot(...to) || 1) + 1) / 2;
      const weight = step.reduce((w, s, k) => w * (s ? place[k] - base[k] : 1 - place[k] + base[k]), facing ** 2 + 0.05);
      total += weight;
      for (let axis = 0; axis < 3; axis++) {
        const light = probe.cube[axis * 2 + (n[axis] < 0 ? 1 : 0)];
        for (let c = 0; c < CHANNELS; c++) out[c] += light[c] * weight * n[axis] ** 2;
      }
    }
    return total ? out.map(value => value / total) : out;
  };
}
