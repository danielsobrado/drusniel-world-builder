/** Metres between two points of the blanket: fine enough for a soft edge, far coarser than the slates it buries. */
const CELL = 0.34;
/** How deep it lies at most, and what share of that is left at its rim, where wind and thaw have thinned it. */
const DEPTH = 0.32;
const RIM = 0.6;
/** Least height of a face's normal for snow to rest on it, and the rise over one cell past which a roof has broken off. */
const HOLDS = 0.28;
const BREAK = CELL * 3;
/** How far the rim reaches down, to close on the slates rather than float above them. */
const TUCK = 0.05;
const NEIGHBOURS = Object.freeze([[1, 0], [-1, 0], [0, 1], [0, -1]]);

/** Height of the topmost face that holds snow over every point of a grid, NaN where there is none. */
function roofHeights({ attributes: { position: { array: at } }, index }) {
  const min = [Infinity, Infinity], max = [-Infinity, -Infinity];
  for (let i = 0; i < at.length; i += 3) for (const [axis, value] of [at[i], at[i + 2]].entries()) {
    min[axis] = Math.min(min[axis], value); max[axis] = Math.max(max[axis], value);
  }
  const count = [0, 1].map((axis) => Math.max(2, Math.round((max[axis] - min[axis]) / CELL) + 1));
  // The outermost points stand a hand inside the roof's edge, on it rather than beside it.
  const step = [0, 1].map((axis) => (max[axis] - min[axis] - 0.1) / (count[axis] - 1));
  const from = min.map((value) => value + 0.05), heights = new Float32Array(count[0] * count[1]).fill(NaN);
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
    const ux = at[b] - at[a], uy = at[b + 1] - at[a + 1], uz = at[b + 2] - at[a + 2];
    const vx = at[c] - at[a], vy = at[c + 1] - at[a + 1], vz = at[c + 2] - at[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (!(ny > HOLDS * Math.hypot(nx, ny, nz))) continue;
    const range = (axis, offset) => [Math.ceil((Math.min(at[a + offset], at[b + offset], at[c + offset]) - from[axis]) / step[axis]),
      Math.floor((Math.max(at[a + offset], at[b + offset], at[c + offset]) - from[axis]) / step[axis])];
    const [x0, x1] = range(0, 0), [z0, z1] = range(1, 2);
    for (let row = Math.max(0, z0); row <= Math.min(count[1] - 1, z1); row += 1) {
      for (let column = Math.max(0, x0); column <= Math.min(count[0] - 1, x1); column += 1) {
        const px = from[0] + column * step[0] - at[a], pz = from[1] + row * step[1] - at[a + 2];
        // Share of each side: the face seen from above has the area `ny`.
        const s = (pz * vx - px * vz) / ny, t = (px * uz - pz * ux) / ny;
        if (s < -1e-4 || t < -1e-4 || s + t > 1.0001) continue;
        const height = at[a + 1] + s * uy + t * vy, cell = row * count[0] + column;
        if (!(heights[cell] >= height)) heights[cell] = height;
      }
    }
  }
  return { heights, count, from, step };
}

/** A lazy swell of the snow, metres across, the same wherever the blanket is built. */
const swell = (x, z) => 0.5 + 0.25 * (Math.sin(x * 1.7 + Math.sin(z * 1.1) * 1.3) + Math.sin(z * 2.1 + Math.cos(x * 0.9) * 1.7));

/**
 * The snow a building's roof carries when it has snowed hard, as one more part of its mesh. It is read off the finished
 * roof, so any roof of any builder gets one: its height over a coarse grid, smoothed across the slates, with a thinner,
 * uneven rim. `snowDepth` says how far each point sinks when there is no snow (TownSnowMaterial).
 *
 * @param {Array<{ slot: string, attributes: object, index: ?ArrayLike<number> }>} parts of a `LabMesh`
 * @returns {?object} a part of slot `snow`, or null for a building without a roof that holds any
 */
export function roofSnowBlanket(parts) {
  const roof = parts.find(({ slot, index }) => slot === 'roof' && index?.length);
  if (!roof) return null;
  const { heights, count: [columns, rows], from, step } = roofHeights(roof);
  const heightOf = (column, row) => (column < 0 || row < 0 || column >= columns || row >= rows ? NaN : heights[row * columns + column]);
  const joined = (here, there) => Math.abs(here - there) < BREAK;
  const points = new Map(), positions = [], normals = [], depths = [], index = [];
  const point = (column, row) => {
    const key = row * columns + column;
    let found = points.get(key);
    if (found === undefined) {
      const here = heightOf(column, row), x = from[0] + column * step[0], z = from[1] + row * step[1];
      const near = NEIGHBOURS.map(([dc, dr]) => heightOf(column + dc, row + dr)).filter((height) => joined(here, height));
      const even = near.reduce((sum, height) => sum + height, here) / (near.length + 1);
      const depth = DEPTH * (0.65 + 0.35 * swell(x, z)) * (near.length < 4 ? RIM : 1);
      found = positions.length / 3;
      points.set(key, found);
      positions.push(x, Math.max(here, even) + depth, z);
      depths.push(Math.max(here, even) + depth - here);
      normals.push(0, 0, 0);
    }
    return found;
  };
  const edges = new Map();
  const triangle = (a, b, c) => {
    index.push(a, b, c);
    for (const [one, other] of [[a, b], [b, c], [c, a]]) if (!edges.delete(`${other},${one}`)) edges.set(`${one},${other}`, [one, other]);
  };
  for (let row = 0; row < rows - 1; row += 1) {
    for (let column = 0; column < columns - 1; column += 1) {
      const corners = [[column, row], [column, row + 1], [column + 1, row + 1], [column + 1, row]];
      const at = corners.map(([c, r]) => heightOf(c, r));
      if (!(Math.max(...at) - Math.min(...at) < BREAK * 1.5)) continue;
      const [a, b, c, d] = corners.map(([col, r]) => point(col, r));
      triangle(a, b, c);
      triangle(a, c, d);
    }
  }
  if (!index.length) return null;
  // The rim turns down onto the slates; it shares its upper points, so the light rolls over it.
  const tucked = new Map();
  const under = (top) => {
    if (!tucked.has(top)) {
      tucked.set(top, positions.length / 3);
      positions.push(positions[top * 3], positions[top * 3 + 1] - depths[top] - TUCK, positions[top * 3 + 2]);
      depths.push(0);
      normals.push(0, 0, 0);
    }
    return tucked.get(top);
  };
  for (const [one, other] of [...edges.values()]) index.push(other, one, under(one), other, under(one), under(other));
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
    const u = [0, 1, 2].map((axis) => positions[b + axis] - positions[a + axis]), v = [0, 1, 2].map((axis) => positions[c + axis] - positions[a + axis]);
    const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const corner of [a, b, c]) for (const axis of [0, 1, 2]) normals[corner + axis] += normal[axis];
  }
  for (let i = 0; i < normals.length; i += 3) {
    const length = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
    for (const axis of [0, 1, 2]) normals[i + axis] /= length;
  }
  const attribute = (values, itemSize) => ({ array: Float32Array.from(values), itemSize, normalized: false });
  return {
    slot: 'snow', index: Uint32Array.from(index),
    attributes: { position: attribute(positions, 3), normal: attribute(normals, 3), snowDepth: attribute(depths, 1) },
  };
}
