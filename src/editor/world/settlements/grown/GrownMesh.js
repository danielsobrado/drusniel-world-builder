import { cutBlock, STONE_FACES } from '../../../craft/CutStone.js';
import { createRandom } from '../../../workshop/ProceduralRandom.js';

/**
 * Geometry for buildings grown rather than built: limbs, swept surfaces, boards and leaves, gathered per
 * material slot as plain typed arrays. The frame is the workshop's: y up from the pad, front toward +z.
 * No three, so it runs in the mesh worker.
 */

/** Texture repeats per metre: the workshop's own density (WorkshopProjectedUv). */
const UV_DENSITY = 0.58;
/** Slots whose material has one colour of its own (ProceduralWorkshopMaterials). */
const PLAIN_SLOTS = new Set(['recess', 'glow', 'metal']);

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scaled = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit = (a) => { const length = Math.hypot(...a) || 1; return [a[0] / length, a[1] / length, a[2] / length]; };
export const lerp = (a, b, t) => a + (b - a) * t;
export const mixed = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
/** A point round the middle: `angle` from the front (+z) toward +x, `radius` out, `y` up. */
export const polar = (angle, radius, y) => [Math.sin(angle) * radius, y, Math.cos(angle) * radius];

/** A smooth line through `points`, `steps` to a span. */
export function spline(points, steps) {
  const line = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const [p0, p1, p2, p3] = [points[Math.max(0, index - 1)], points[index], points[index + 1], points[Math.min(points.length - 1, index + 2)]];
    for (let step = 0; step < steps; step += 1) {
      const t = step / steps;
      line.push(p1.map((_, axis) => 0.5 * (2 * p1[axis] + (p2[axis] - p0[axis]) * t
        + (2 * p0[axis] - 5 * p1[axis] + 4 * p2[axis] - p3[axis]) * t * t
        + (3 * p1[axis] - p0[axis] - 3 * p2[axis] + p3[axis]) * t * t * t)));
    }
  }
  line.push([...points.at(-1)]);
  return line;
}

export class GrownMesh {
  /** @param {{ seed: number, fine: boolean }} options `fine`: the near tier rather than the far one */
  constructor({ seed, fine }) {
    this.random = createRandom(seed);
    this.fine = fine;
    this.slots = new Map();
    this.use('wood');
  }

  use(slot) {
    if (!this.slots.has(slot)) this.slots.set(slot, { positions: [], normals: [], uvs: [], colors: [], indices: [] });
    this.slot = this.slots.get(slot);
    return this;
  }

  /** A number within `spread` either side of `value`, as a share of it. */
  vary(value, spread) {
    return value * (1 + (this.random() * 2 - 1) * spread);
  }

  shade(color, spread = 0.12) {
    return scaled(color, this.vary(1, spread));
  }

  vertex(position, normal, uv, color) {
    const { positions, normals, uvs, colors } = this.slot;
    positions.push(...position);
    normals.push(...normal);
    uvs.push(uv[0] * UV_DENSITY, uv[1] * UV_DENSITY);
    colors.push(...color);
    return positions.length / 3 - 1;
  }

  /** A flat four-sided face, its corners counter-clockwise seen from outside. */
  face(corners, color, uvs = null) {
    const normal = unit(cross(sub(corners[1], corners[0]), sub(corners[3], corners[0])));
    const [width, height] = [Math.hypot(...sub(corners[1], corners[0])), Math.hypot(...sub(corners[3], corners[0]))];
    const at = uvs ?? [[0, 0], [width, 0], [width, height], [0, height]];
    const [a, b, c, d] = corners.map((corner, index) => this.vertex(corner, normal, at[index], color));
    this.slot.indices.push(a, b, c, a, c, d);
  }

  /**
   * A grown limb along `points`, tapering through `radii` (one a point).
   * @param {{ sides?: number, steps?: number, color: number[], flutes?: number, depth?: number, capped?: boolean }} options
   *   `flutes` and `depth`: growth channels round it, and how deep they cut as a share of the radius
   */
  limb(points, radii, { sides = 7, steps = 4, color, flutes = 0, depth = 0, capped = true }) {
    const spans = this.fine ? steps : Math.max(1, Math.ceil(steps / 3));
    const around = this.fine ? sides : Math.max(4, Math.ceil(sides * 0.6));
    const line = spline(points, spans), last = line.length - 1;
    const offset = this.random() * 9, turn = this.random() * 6.283;
    // Whole repeats round the limb, so its bark has no seam.
    const girth = Math.max(1, Math.round(Math.PI * 2 * Math.max(...radii) * UV_DENSITY)) / UV_DENSITY;
    let side = null, travelled = offset, previous = null;
    const rings = line.map((centre, index) => {
      const along = unit(sub(line[Math.min(last, index + 1)], line[Math.max(0, index - 1)]));
      side = unit(cross(side ? cross(along, side) : Math.abs(along[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], along));
      const up = cross(along, side);
      const span = index / spans, from = Math.min(radii.length - 1, Math.floor(span));
      const radius = lerp(radii[from], radii[Math.min(radii.length - 1, from + 1)], span - from);
      if (previous) travelled += Math.hypot(...sub(centre, previous));
      previous = centre;
      const ring = [];
      for (let step = 0; step <= around; step += 1) {
        const angle = Math.PI * 2 * step / around;
        const channel = flutes ? Math.sin(angle * flutes + turn + span * 0.35) : 0;
        const out = add(scaled(side, Math.cos(angle)), scaled(up, Math.sin(angle)));
        const lean = flutes ? scaled(add(scaled(side, -Math.sin(angle)), scaled(up, Math.cos(angle))), -Math.cos(angle * flutes + turn + span * 0.35) * depth * flutes * 0.6) : [0, 0, 0];
        ring.push(this.vertex(add(centre, scaled(out, radius * (1 + channel * depth))), unit(add(out, lean)), [girth * step / around, travelled], scaled(color, 1 + channel * depth * 1.6)));
      }
      return ring;
    });
    for (let index = 0; index < last; index += 1) {
      for (let step = 0; step < around; step += 1) {
        const [a, b, c, d] = [rings[index][step], rings[index][step + 1], rings[index + 1][step + 1], rings[index + 1][step]];
        this.slot.indices.push(a, b, c, a, c, d);
      }
    }
    if (capped) for (const [at, towards] of [[0, 1], [last, last - 1]]) this.cap(line[at], unit(sub(line[at], line[towards])), rings[at], color, at === 0);
  }

  cap(centre, normal, ring, color, reversed) {
    const { positions, indices } = this.slot;
    const middle = this.vertex(centre, normal, [0, 0], scaled(color, 0.8));
    const rim = ring.map((index) => this.vertex(positions.slice(index * 3, index * 3 + 3), normal, [0.2, 0.2], scaled(color, 0.8)));
    for (let step = 1; step < rim.length; step += 1) indices.push(middle, ...(reversed ? [rim[step], rim[step - 1]] : [rim[step - 1], rim[step]]));
  }

  /** A hand-cut stone of `[width, height, length]` about `centre`, turned by `yaw`; far off, a plain block. */
  stone(centre, [width, height, length], yaw, color) {
    if (!this.fine) return this.box(centre, [width, height, length], yaw, color);
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    const corners = [-1, 1].flatMap((up) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([right, front]) => {
      const [x, z] = [right * width / 2, front * length / 2];
      return add(centre, [cos * x + sin * z, up * height / 2, cos * z - sin * x]);
    }));
    const { points, normals } = cutBlock(corners, Math.floor(this.random() * 2 ** 31));
    for (const face of STONE_FACES) {
      // Flat across its broadest way: the texture is laid on each face by its own plane.
      const normal = unit(cross(sub(points[face[1]], points[face[0]]), sub(points[face[2]], points[face[0]]))).map(Math.abs);
      const axis = normal.indexOf(Math.max(...normal)), [u, v] = [[2, 1], [0, 2], [0, 1]][axis];
      const ids = face.map((point) => this.vertex(points[point], normals[point], [points[point][u], points[point][v]], scaled(color, 0.9 + 0.1 * normals[point][1])));
      for (let index = 2; index < ids.length; index += 1) this.slot.indices.push(ids[0], ids[index - 1], ids[index]);
    }
    return undefined;
  }

  /** A block `[width, height, length]` about `centre`, turned by `yaw`; its grain runs along its length. */
  box(centre, [width, height, length], yaw, color) {
    const x = [Math.cos(yaw) * width / 2, 0, -Math.sin(yaw) * width / 2], y = [0, height / 2, 0], z = [Math.sin(yaw) * length / 2, 0, Math.cos(yaw) * length / 2];
    const corner = (i, j, k) => add(centre, add(add(scaled(x, i), scaled(y, j)), scaled(z, k)));
    const start = this.random() * 5;
    const long = (across) => [[start, 0], [start + across, 0], [start + across, length], [start, length]];
    this.face([corner(-1, 1, 1), corner(1, 1, 1), corner(1, 1, -1), corner(-1, 1, -1)], color, long(width));
    this.face([corner(-1, -1, -1), corner(1, -1, -1), corner(1, -1, 1), corner(-1, -1, 1)], scaled(color, 0.8), long(width));
    this.face([corner(1, -1, -1), corner(1, 1, -1), corner(1, 1, 1), corner(1, -1, 1)], scaled(color, 0.92), long(height));
    this.face([corner(-1, 1, -1), corner(-1, -1, -1), corner(-1, -1, 1), corner(-1, 1, 1)], scaled(color, 0.92), long(height));
    this.face([corner(-1, -1, 1), corner(1, -1, 1), corner(1, 1, 1), corner(-1, 1, 1)], scaled(color, 0.88));
    this.face([corner(1, -1, -1), corner(-1, -1, -1), corner(-1, 1, -1), corner(1, 1, -1)], scaled(color, 0.88));
  }

  /**
   * A curved sheet: `at(u, v)` for u and v from 0 to 1, seen from the side its u then v turn counter-clockwise on.
   * @param {{ color: number[] | ((u: number, v: number) => number[]), size?: [number, number], uv?: (u: number, v: number) => [number, number], flip?: boolean }} options
   *   its texture's metres: `size` along u and v, or `uv` point by point
   */
  sheet(at, across, up, { color, size = [1, 1], uv = (u, v) => [size[0] * u, size[1] * v], flip = false }) {
    const grid = [], tint = typeof color === 'function' ? color : () => color;
    for (let j = 0; j <= up; j += 1) for (let i = 0; i <= across; i += 1) grid.push(at(i / across, j / up));
    const point = (i, j) => grid[Math.min(up, Math.max(0, j)) * (across + 1) + Math.min(across, Math.max(0, i))];
    const ids = [];
    for (let j = 0; j <= up; j += 1) {
      for (let i = 0; i <= across; i += 1) {
        const normal = unit(cross(sub(point(i + 1, j), point(i - 1, j)), sub(point(i, j + 1), point(i, j - 1))));
        ids.push(this.vertex(point(i, j), flip ? scaled(normal, -1) : normal, uv(i / across, j / up), tint(i / across, j / up)));
      }
    }
    for (let j = 0; j < up; j += 1) {
      for (let i = 0; i < across; i += 1) {
        const [a, b, c, d] = [ids[j * (across + 1) + i], ids[j * (across + 1) + i + 1], ids[(j + 1) * (across + 1) + i + 1], ids[(j + 1) * (across + 1) + i]];
        this.slot.indices.push(...(flip ? [a, c, b, a, d, c] : [a, b, c, a, c, d]));
      }
    }
  }

  /** One leaf from its stalk: `tip` the way it points, `out` the way it faces, its edges bent back from its middle. */
  leaf(stalk, tip, out, length, width, color) {
    const along = unit(tip), side = unit(cross(along, out)), face = cross(side, along), normal = unit(out);
    const edge = (hand) => add(add(stalk, scaled(along, length * 0.42)), add(scaled(side, hand * width / 2), scaled(face, width * -0.16)));
    const [a, b, c, d] = [stalk, edge(1), add(stalk, scaled(along, length)), edge(-1)]
      .map((point, index) => this.vertex(point, unit(add(normal, scaled(side, index === 1 ? 0.35 : index === 3 ? -0.35 : 0))), [0, 0], scaled(color, index === 0 ? 0.74 : index === 2 ? 1.14 : 0.95)));
    this.slot.indices.push(a, b, c, a, c, d);
  }

  /** Every slot as packed mesh data (SettlementMeshData). */
  parts() {
    return [...this.slots].filter(([, { indices }]) => indices.length).map(([slot, { positions, normals, uvs, colors, indices }]) => ({
      slot,
      attributes: {
        position: { array: new Float32Array(positions), itemSize: 3, normalized: false },
        normal: { array: new Float32Array(normals), itemSize: 3, normalized: false },
        uv: { array: new Float32Array(uvs), itemSize: 2, normalized: false },
        ...(PLAIN_SLOTS.has(slot) ? {} : { color: { array: new Float32Array(colors), itemSize: 3, normalized: false } }),
      },
      index: new Uint32Array(indices),
    }));
  }
}
