import { add, cross, dot, lerp, scaled, sub, unit } from '../grown/GrownMesh.js';
import { COURSE, halfWidthAt, standingSpans } from './ruinWall.js';
import { RUIN_PALETTE as P } from './ruinPalette.js';
import { hashInts } from '../hashInts.js';
import { LOST_DEPTH, chipOf, hasLostFace, settled, weathered } from './weathering.js';

/** Metres a wall goes on below its pad. */
const FOOTING = 0.84;
const BEVEL = 0.035, BEHIND = 0.05;
/** How far joints wander, as a share of a stone, and how much of its height an uncovered stone may have lost. */
const UNEVEN = 0.4, SLUMP = 0.3;
/** Steps a pointed frame is laid in, and how far it stands proud of the wall and over its edge. */
const VOUSSOIRS = 9, PROUD = 0.07, RING = 0.24;

/**
 * One squared stone: `at(a, b, c)` places a point by its shares along, up and in. On the near tier the edges of both
 * its faces are bevelled, which is what makes the courses readable, and it may have lost a corner (`chip`, chipOf).
 */
export function hewn(mesh, at, size, color, { top = true, ends = true, back = true, under = false, chip } = {}) {
  const [x, y, z] = mesh.fine ? size.map((metres) => Math.min(0.3, BEVEL / metres)) : [0, 0, 0], rear = 1 - (back ? z : 0);
  const dark = scaled(color, 0.6);
  dressed(mesh, at, [x, y, z], color, chip);
  if (back) dressed(mesh, (i, j, k) => at(1 - i, j, 1 - k), [x, y, z], scaled(color, 0.85));
  if (top) mesh.face([at(0, 1, z), at(1, 1, z), at(1, 1, rear), at(0, 1, rear)], scaled(color, 1.08));
  if (under) mesh.face([at(0, 0, rear), at(1, 0, rear), at(1, 0, z), at(0, 0, z)], dark);
  if (ends) {
    mesh.face([at(0, 0, rear), at(0, 0, z), at(0, 1, z), at(0, 1, rear)], scaled(color, 0.8));
    mesh.face([at(1, 0, z), at(1, 0, rear), at(1, 1, rear), at(1, 1, z)], scaled(color, 0.8));
  }
}

/** One face of a stone and, on the near tier, the bevels round it. */
function dressed(mesh, at, [x, y, z], color, chip) {
  const dark = scaled(color, 0.6), inset = [0, 1, 2, 3].map((corner) => (chip?.corner === corner ? chip.cut : [x, y]));
  const ring = [at(0, 0, z), at(1, 0, z), at(1, 1, z), at(0, 1, z)];
  const face = [at(inset[0][0], inset[0][1], 0), at(1 - inset[1][0], inset[1][1], 0), at(1 - inset[2][0], 1 - inset[2][1], 0), at(inset[3][0], 1 - inset[3][1], 0)];
  mesh.face(face, color);
  if (!mesh.fine) return;
  for (const [side, tone] of [dark, dark, scaled(color, 1.12), dark].entries()) {
    const next = (side + 1) % 4;
    mesh.face([ring[side], ring[next], face[next], face[side]], tone);
  }
}

/** The sides of the hollow left where a stone has lost its face, `depth` (a share of the wall) deep. */
function hollowed(mesh, at, depth, color) {
  const dark = scaled(color, 0.45), corners = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (const [index, [i, j]] of corners.entries()) {
    const [k, l] = corners[(index + 1) % 4];
    mesh.face([at(i, j, 0), at(k, l, 0), at(k, l, depth), at(i, j, depth)], dark);
  }
}

/**
 * Every stone of a wall (ruinWall) that still stands, with frames round its openings. Each course lies on what is
 * left of the one below, its joints half a stone along from that one's.
 */
export function layWall(mesh, wall, { color = P.basalt, spread = 0.2 } = {}) {
  const { length, thickness, height, openings } = wall, { random } = mesh, host = settled(wall, random);
  const course = mesh.fine ? COURSE : COURSE * 2, run = length / Math.max(1, Math.round(length / (mesh.fine ? 0.86 : 1.9)));
  /** Stones end behind the face of a frame, not in it. */
  const inset = (edge, v) => (openings.some((opening) => Math.abs(Math.abs(edge - opening.u) - (halfWidthAt(opening, v) ?? -1)) < 1e-6) ? BEHIND : 0);
  mesh.use('stone');
  for (let row = 0, low = -FOOTING; low < height - 0.02; row += 1, low += course) {
    const high = Math.min(low + course, height), above = standingSpans(wall, high, high + course);
    for (const [from, to] of standingSpans(wall, low, high)) {
      const shift = -length / 2 + (row % 2 ? run / 2 : 0), joint = (index) => index * run + shift + (hashInts(row, index + 64) / 0x100000000 - 0.5) * run * UNEVEN;
      for (let index = Math.floor((from - shift) / run) - 1; joint(index) < to - 0.02; index += 1) {
        const [left, right] = [Math.max(from, joint(index)), Math.min(to, joint(index + 1))], last = left === from || right === to;
        const a = left + inset(left, (low + high) / 2), b = right - inset(right, (low + high) / 2);
        if (b - a < 0.02) continue;
        const under = (reach) => above.some(([start, end]) => start <= a - reach + 0.01 && end >= b + reach - 0.01), covered = under(0), bare = !above.some(([start, end]) => start < b && end > a), size = [b - a, high - low, thickness];
        const at = (i, j, k) => host.at(lerp(a, b, i), lerp(low, high, j), k * thickness), tone = weathered(mesh.shade(color, spread), wall, (a + b) / 2, (low + high) / 2, random);
        if (mesh.fine && covered && !last && low > 0 && hasLostFace(random)) {
          hollowed(mesh, at, LOST_DEPTH / thickness, tone);
          hewn(mesh, (i, j, k) => at(i, j, lerp(LOST_DEPTH / thickness, 1, k)), size, scaled(tone, 0.7));
          continue;
        }
        // What lies open to the weather on top has slumped a little.
        const slump = !bare || !mesh.fine ? [0, 0] : [random() * SLUMP, random() * SLUMP];
        hewn(mesh, (i, j, k) => at(i, j - (j > 0.5 ? lerp(slump[0], slump[1], i) : 0), k), size, tone, { top: !covered, ends: last || !under(run), chip: chipOf(random, size) });
      }
    }
  }
  for (const opening of openings) frame(mesh, { ...wall, host }, opening);
}

/** A ring of dressed stones round an opening, over the ends of the courses it cuts. */
function frame(mesh, wall, opening) {
  const { host, thickness } = wall, { u, v, height } = opening, count = mesh.fine ? VOUSSOIRS : 4;
  for (const side of [-1, 1]) {
    const line = Array.from({ length: count + 1 }, (_, index) => { const up = v + height * (index / count); return [side * (halfWidthAt(opening, Math.min(up, v + height - 1e-6)) ?? 0), up]; });
    line[count][0] = 0;
    for (let index = 1; index <= count; index += 1) {
      const [a, b] = [line[index - 1], line[index]], [du, dv] = [b[0] - a[0], b[1] - a[1]], run = Math.hypot(du, dv) || 1;
      // Outward, square to the edge; level at the jambs and turning up towards the point.
      const out = [side * dv / run * RING, -side * du / run * RING];
      const reach = (i) => (side > 0 ? i : 1 - i), set = (mesh.random() - 0.5) * 0.04;
      hewn(mesh, (i, j, k) => host.at(u + lerp(a[0], b[0], j) + out[0] * reach(i), lerp(a[1], b[1], j) + out[1] * reach(i), lerp(set - PROUD, thickness + PROUD, k)), [RING, run, thickness], weathered(mesh.shade(P.trim, 0.16), wall, u + a[0], a[1], mesh.random), { under: true, chip: chipOf(mesh.random, [RING, run]) });
    }
  }
}

/** A loose block, lying as it fell: part in the ground. */
export function fallenBlock(mesh, { x, z, size, yaw, lean }) {
  const [w, h, d] = [size, size * 0.62, size * 0.74], along = unit([Math.cos(yaw), lean, -Math.sin(yaw)]), out = unit(cross(along, [0, 1, 0])), up = cross(out, along);
  // Broken in the fall: every corner lost something of its own.
  const worn = Array.from({ length: 8 }, () => [0, 1, 2].map(() => 1 - mesh.random() * 0.34));
  const at = (i, j, k) => {
    const [a, b, c] = worn[(i > 0.5) + (j > 0.5) * 2 + (k > 0.5) * 4];
    return add([x, h * 0.22, z], add(add(scaled(along, (i - 0.5) * w * a), scaled(up, (j - 0.5) * h * b)), scaled(out, (0.5 - k) * d * c)));
  };
  const faces = dot(cross(sub(at(1, 0, 0), at(0, 0, 0)), sub(at(0, 1, 0), at(0, 0, 0))), sub(at(0, 0, 0), at(0, 0, 1))) > 0;
  mesh.use('stone');
  hewn(mesh, faces ? at : (i, j, k) => at(1 - i, j, k), [w, h, d], mesh.shade(P.basalt, 0.2));
}
