import { add, lerp, scaled } from './GrownMesh.js';
import { GROWN_PALETTE as P } from './grownPalette.js';

/** Shape of an opening in a grown wall: width, sill, head, all in metres; the head is a pointed bough arch. */
const OPENINGS = Object.freeze({
  door: Object.freeze({ width: 1.14, sill: 0, head: 2.2 }),
  window: Object.freeze({ width: 0.86, sill: 0.95, head: 2 }),
});

/** Height of an opening's arch above its foot, `across` from −1 to 1 of its width. */
const archAt = ({ sill, head, width }, across) => head - (head - sill > 1.4 ? 0.62 : 0.5) * width * Math.abs(across) ** 1.7;

/**
 * One bay of wall between two ribs: daub with woven withies over its lower part, or an opening framed in
 * bent limbs. `at(along, y, out)` is a point of the wall: metres from the bay's middle, above the floor, and
 * out from the wall's outer face.
 */
export function growBay(mesh, { at, width, height, thickness, opening = null, weave = 1 }) {
  const shape = OPENINGS[opening], half = width / 2, shift = mesh.random() * 7;
  const panel = (from, to, bottom, top, columns) => {
    for (const [out, flip] of [[0, false], [-thickness, true]]) {
      mesh.use('mortar').sheet((u, v) => { const x = lerp(from, to, u); return at(x, lerp(bottom(x), top(x), v), out); },
        columns, 1, { color: P.daub, uv: (u, v) => { const x = lerp(from, to, u); return [x + shift, lerp(bottom(x), top(x), v)]; }, flip });
    }
  };
  const across = mesh.fine ? 3 : 1;
  if (!shape) panel(-half, half, () => 0, () => height, across);
  else {
    const edge = shape.width / 2, arch = (x) => archAt(shape, x / edge), steps = mesh.fine ? 8 : 4;
    panel(-half, -edge, () => 0, () => height, 1);
    panel(edge, half, () => 0, () => height, 1);
    panel(-edge, edge, arch, () => height, steps);
    if (shape.sill) panel(-edge, edge, () => 0, () => shape.sill, across);
    frame(mesh, { at, shape, arch, edge, thickness });
    if (opening === 'window') {
      mesh.use('recess').sheet((u, v) => { const x = lerp(-edge, edge, u); return at(x, lerp(shape.sill, arch(x), v), -thickness * 0.45); }, steps, 1, { color: [1, 1, 1], size: [shape.width, 1] });
    }
  }
  if (mesh.fine) weaveBay(mesh, { at, half, top: height * weave, shape });
}

function frame(mesh, { at, shape, arch, edge, thickness }) {
  const line = [at(-edge, shape.sill - (shape.sill ? 0.06 : 0), -thickness / 2)];
  for (let step = 0; step <= 6; step += 1) { const x = lerp(-edge, edge, step / 6); line.push(at(x, arch(x), -thickness / 2)); }
  line.push(at(edge, shape.sill - (shape.sill ? 0.06 : 0), -thickness / 2));
  mesh.use('wood').limb(line, line.map((_, index) => mesh.vary(index === 0 || index === line.length - 1 ? 0.12 : 0.095, 0.12)), { sides: 6, steps: 2, color: mesh.shade(P.limb) });
  if (shape.sill) mesh.limb([at(-edge - 0.16, shape.sill - 0.03, 0), at(0, shape.sill - 0.07, 0.05), at(edge + 0.16, shape.sill - 0.03, 0)], [0.07, 0.085, 0.07], { sides: 6, steps: 2, color: mesh.shade(P.limb) });
}

/** Withies woven in and out, each course against the last, stopping at an opening's frame. */
function weaveBay(mesh, { at, half, top, shape }) {
  const pitch = 0.085, stakes = 5;
  mesh.use('wood');
  for (let course = 0, y = 0.1; y < top; course += 1, y += pitch) {
    const open = shape && y > shape.sill - 0.12 && y < shape.head ? shape.width / 2 + 0.08 : 0;
    const spans = open ? [[-half, -open], [open, half]] : [[-half, half]];
    for (const [from, to] of spans) {
      const turns = Math.max(1, Math.round((to - from) / (half * 2) * stakes));
      const points = Array.from({ length: turns + 1 }, (_, index) => {
        const share = index / turns;
        return at(lerp(from, to, share), y + (mesh.random() - 0.5) * 0.02, (index + course) % 2 ? 0.075 : 0.005);
      });
      mesh.limb(points, points.map(() => mesh.vary(0.03, 0.2)), { sides: 4, steps: 2, color: mesh.shade(P.withy, 0.22), capped: false });
    }
  }
}

/** A railing along `points` at the walking surface: grown posts, a thick handrail and woven rails below it. */
export function growRail(mesh, points, height) {
  const lift = (point, y) => add(point, [0, y, 0]);
  mesh.use('wood');
  for (const point of points) mesh.limb([lift(point, -0.1), lift(point, height * 0.5), lift(point, height + 0.04)], [0.065, 0.048, 0.055], { sides: 5, steps: 2, color: mesh.shade(P.limb) });
  mesh.limb(points.map((point) => lift(point, mesh.vary(height, 0.012))), points.map(() => mesh.vary(0.055, 0.12)), { sides: 6, steps: 3, color: scaled(P.limb, 1.06) });
  for (const share of mesh.fine ? [0.18, 0.36, 0.54, 0.74] : [0.4]) {
    mesh.limb(points.map((point) => lift(point, height * mesh.vary(share, 0.1))), points.map(() => mesh.vary(0.026, 0.2)), { sides: 4, steps: 3, color: mesh.shade(P.withy, 0.2) });
  }
}
