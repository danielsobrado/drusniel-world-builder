import { add, lerp, polar, scaled, sub, unit } from './GrownMesh.js';
import { GROWN_PALETTE as P, pick } from './grownPalette.js';

/**
 * A roof of living leaves over boards. `at(u, v)` runs round or along the roof by `u` and from its eave to its
 * top by `v`; `width(v)` is the metres round it at `v`.
 */
export function growLeafRoof(mesh, { at, width, rise, courses, columns, closed = false }) {
  mesh.use('wood').sheet((u, v) => add(at(u, v), [0, -0.1, 0]), columns, 5, { color: P.boardDark, size: [width(0), rise], flip: true });
  mesh.use('foliage').sheet(at, columns, 5, { color: P.shadowLeaf, size: [1, 1] });
  const step = 0.004, span = mesh.fine ? 0.25 : 0.62;
  for (let course = 0; course < courses; course += 1) {
    const v = course / courses, length = rise / courses * 2.1;
    const count = Math.max(5, Math.round(width(v) / span));
    for (let index = 0; index < count + (closed ? 0 : 1); index += 1) {
      const u = Math.min(1, Math.max(0, (index + (course % 2) * 0.5 + (mesh.random() - 0.5) * 0.3) / count));
      const from = Math.min(1, v + 1.6 / courses), root = at(u, from), below = at(u, Math.max(0, from - 0.03));
      const tangent = sub(at(Math.min(1, u + step), from), at(Math.max(0, u - step), from));
      const down = unit(sub(below, root)), out = unit(outward(tangent, down));
      const reach = mesh.vary(length * (mesh.fine ? 1 : 1.15), 0.18);
      mesh.leaf(add(root, scaled(out, 0.05)), add(down, scaled(out, 0.12 + mesh.random() * 0.14)), out, reach, width(v) / count * 1.55, mesh.shade(pick(mesh, P.shingles), 0.1));
    }
  }
}

const outward = (tangent, down) => [down[1] * tangent[2] - down[2] * tangent[1], down[2] * tangent[0] - down[0] * tangent[2], down[0] * tangent[1] - down[1] * tangent[0]];

/** A rounded mass of leaves: a dark heart so no sky shows through, and leaves standing out all over it. */
export function growLeafMass(mesh, centre, [wide, tall], leaves) {
  const [rings, around] = mesh.fine ? [5, 9] : [4, 6], lumps = Array.from({ length: 3 }, () => mesh.random() * 6.28);
  const swell = (angle, rise) => 1 + 0.12 * Math.sin(angle * 2 + lumps[0]) + 0.1 * Math.sin(angle * 3 + rise * 4 + lumps[1]) + 0.06 * Math.sin(rise * 7 + lumps[2]);
  const point = (angle, rise, size) => {
    const radius = Math.cos(rise) * wide * swell(angle, rise) * size;
    return add(centre, [Math.sin(angle) * radius, Math.sin(rise) * tall * swell(angle, rise) * size * (rise < 0 ? 0.7 : 1), Math.cos(angle) * radius]);
  };
  mesh.use('foliage').sheet((u, v) => point(u * Math.PI * 2, (v - 0.5) * Math.PI * 0.998, 0.84), around, rings,
    { color: (_, v) => scaled(P.shadowLeaf, lerp(0.8, 1.5, v)), size: [1, 1] });
  const count = Math.round(leaves * (mesh.fine ? 1 : 0.22)), size = mesh.fine ? 0.5 : 1.2;
  for (let index = 0; index < count; index += 1) {
    const height = 1 - (index + 0.5) / count * 1.82, rise = Math.asin(height), angle = index * 2.39996 + mesh.random() * 0.5;
    const stalk = point(angle, rise, 0.82 + mesh.random() * 0.2), out = unit(add(unit([Math.sin(angle) * Math.cos(rise), height * wide / tall, Math.cos(angle) * Math.cos(rise)]), scaled([mesh.random() - 0.5, mesh.random() - 0.5, mesh.random() - 0.5], 0.7)));
    const sideways = unit([Math.cos(angle) * (mesh.random() - 0.5) * 2, -0.55 - mesh.random() * 0.6, -Math.sin(angle) * (mesh.random() - 0.5) * 2]);
    const tip = unit(add(sideways, scaled(out, 0.45)));
    // Lit by the sky: leaves under a mass are darker than those on top of it.
    const light = lerp(0.62, 1.12, (height + 1) / 2);
    mesh.leaf(stalk, tip, out, mesh.vary(size, 0.3), mesh.vary(size * 0.66, 0.2), scaled(mesh.shade(pick(mesh, P.leaves), 0.12), light));
  }
}

/** Leaf masses laid over a crown's dome, each on its own bough from `fork`. */
export function growCrown(mesh, { y, radius, rise, fork, boughs, perMass }) {
  const masses = [];
  const ring = (count, share, height, turn, size) => {
    for (let index = 0; index < count; index += 1) {
      const angle = Math.PI * 2 * (index + turn + (mesh.random() - 0.5) * 0.35) / count;
      masses.push({ at: polar(angle, mesh.vary(radius * share, 0.08), y + rise * height + (mesh.random() - 0.5) * 0.7), size: mesh.vary(size, 0.12), angle });
    }
  };
  ring(9, 0.69, -0.42, 0, 2.3);
  ring(7, 0.56, 0.12, 0.4, 2.45);
  ring(4, 0.28, 0.58, 0.2, 2.35);
  for (const { at, size } of masses) growLeafMass(mesh, at, [size, size * 0.74], perMass);
  mesh.use('bark');
  for (const { at, angle } of masses.slice(0, boughs)) {
    const [x, height, z] = at, reach = Math.hypot(x, z), elbow = polar(angle, reach * 0.42, lerp(fork[1], height, 0.5));
    mesh.limb([polar(angle, 0.2, fork[1] - 1.1), polar(angle, 0.5, fork[1] + 0.3), elbow, [x * 0.82, height - 0.5, z * 0.82], [x, height + 0.2, z]], [0.6, 0.48, 0.28, 0.16, 0.07], { sides: 7, steps: 4, color: P.bark, flutes: 4, depth: 0.07 });
  }
}
