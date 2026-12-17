import { add, cross, dot, lerp, scaled, sub, unit } from '../grown/GrownMesh.js';
import { COURSE, halfWidthAt, standingSpans } from './ruinWall.js';
import { RUIN_PALETTE as P } from './ruinPalette.js';

/** Metres a wall goes on below its pad. */
const FOOTING = 0.84;
const BEVEL = 0.035;
/** Steps a pointed frame is laid in, and how far it stands proud of the wall and over its edge. */
const VOUSSOIRS = 9, PROUD = 0.07, RING = 0.24;

/**
 * One squared stone: `at(a, b, c)` places a point by its shares along, up and in. Its outer edge is bevelled on the
 * near tier, which is what makes the courses readable.
 */
export function hewn(mesh, at, size, color, { top = true, ends = true, back = true, under = false } = {}) {
  const [x, y, z] = mesh.fine ? size.map((metres) => Math.min(0.3, BEVEL / metres)) : [0, 0, 0];
  const dark = scaled(color, 0.6);
  mesh.face([at(x, y, 0), at(1 - x, y, 0), at(1 - x, 1 - y, 0), at(x, 1 - y, 0)], color);
  if (mesh.fine) {
    mesh.face([at(0, 0, z), at(1, 0, z), at(1 - x, y, 0), at(x, y, 0)], dark);
    mesh.face([at(x, 1 - y, 0), at(1 - x, 1 - y, 0), at(1, 1, z), at(0, 1, z)], scaled(color, 1.12));
    mesh.face([at(0, 0, z), at(x, y, 0), at(x, 1 - y, 0), at(0, 1, z)], dark);
    mesh.face([at(1 - x, y, 0), at(1, 0, z), at(1, 1, z), at(1 - x, 1 - y, 0)], dark);
  }
  if (top) mesh.face([at(0, 1, z), at(1, 1, z), at(1, 1, 1), at(0, 1, 1)], scaled(color, 1.08));
  if (under) mesh.face([at(0, 0, 1), at(1, 0, 1), at(1, 0, z), at(0, 0, z)], dark);
  if (back) mesh.face([at(1, 0, 1), at(0, 0, 1), at(0, 1, 1), at(1, 1, 1)], scaled(color, 0.85));
  if (ends) {
    mesh.face([at(0, 0, 1), at(0, 0, z), at(0, 1, z), at(0, 1, 1)], scaled(color, 0.8));
    mesh.face([at(1, 0, z), at(1, 0, 1), at(1, 1, 1), at(1, 1, z)], scaled(color, 0.8));
  }
}

/**
 * Every stone of a wall (ruinWall) that still stands, with frames round its openings. Each course lies on what is
 * left of the one below, its joints half a stone along from that one's.
 */
export function layWall(mesh, wall, { color = P.basalt, spread = 0.16 } = {}) {
  const { host, length, thickness, height, openings } = wall;
  const course = mesh.fine ? COURSE : COURSE * 2, run = length / Math.max(1, Math.round(length / (mesh.fine ? 0.86 : 1.9)));
  mesh.use('stone');
  for (let row = 0, low = -FOOTING; low < height - 0.02; row += 1, low += course) {
    const high = Math.min(low + course, height), above = standingSpans(wall, high, high + course);
    for (const [from, to] of standingSpans(wall, low, high)) {
      const shift = -length / 2 + (row % 2 ? run / 2 : 0);
      for (let index = Math.floor((from - shift) / run); index * run + shift < to - 0.02; index += 1) {
        const a = Math.max(from, index * run + shift), b = Math.min(to, (index + 1) * run + shift);
        if (b - a < 0.02) continue;
        const covered = above.some(([start, end]) => start <= a + 0.01 && end >= b - 0.01);
        hewn(mesh, (i, j, k) => host.at(lerp(a, b, i), lerp(low, high, j), k * thickness), [b - a, high - low, thickness], mesh.shade(color, spread), { top: !covered, ends: a === from || b === to });
      }
    }
  }
  for (const opening of openings) frame(mesh, wall, opening);
}

/** A ring of dressed stones round an opening, over the ends of the courses it cuts. */
function frame(mesh, { host, thickness }, opening) {
  const { u, v, height } = opening, count = mesh.fine ? VOUSSOIRS : 4;
  for (const side of [-1, 1]) {
    const line = Array.from({ length: count + 1 }, (_, index) => { const up = v + height * (index / count); return [side * (halfWidthAt(opening, Math.min(up, v + height - 1e-6)) ?? 0), up]; });
    line[count][0] = 0;
    for (let index = 1; index <= count; index += 1) {
      const [a, b] = [line[index - 1], line[index]], [du, dv] = [b[0] - a[0], b[1] - a[1]], run = Math.hypot(du, dv) || 1;
      // Outward, square to the edge; level at the jambs and turning up towards the point.
      const out = [side * dv / run * RING, -side * du / run * RING];
      const reach = (i) => (side > 0 ? i : 1 - i);
      hewn(mesh, (i, j, k) => host.at(u + lerp(a[0], b[0], j) + out[0] * reach(i), lerp(a[1], b[1], j) + out[1] * reach(i), lerp(-PROUD, thickness + PROUD, k)), [RING, run, thickness], mesh.shade(P.trim, 0.1), { under: true });
    }
  }
}

/** A loose block, lying as it fell: part in the ground. */
export function fallenBlock(mesh, { x, z, size, yaw, lean }) {
  const [w, h, d] = [size, size * 0.62, size * 0.74], along = unit([Math.cos(yaw), lean, -Math.sin(yaw)]), out = unit(cross(along, [0, 1, 0])), up = cross(out, along);
  const at = (i, j, k) => add([x, h * 0.22, z], add(add(scaled(along, (i - 0.5) * w), scaled(up, (j - 0.5) * h)), scaled(out, (0.5 - k) * d)));
  const faces = dot(cross(sub(at(1, 0, 0), at(0, 0, 0)), sub(at(0, 1, 0), at(0, 0, 0))), sub(at(0, 0, 0), at(0, 0, 1))) > 0;
  mesh.use('stone');
  hewn(mesh, faces ? at : (i, j, k) => at(1 - i, j, k), [w, h, d], mesh.shade(P.basalt, 0.2));
}
