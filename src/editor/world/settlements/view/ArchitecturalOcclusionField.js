const CELL_SIZE = 0.25;
const MAX_CELLS = 65536;
const SAMPLE_BUDGET = 80000;
const RAY_STEPS = [2, 3, 4];
const STRUCTURAL_SLOTS = new Set(['stone', 'mortar', 'wood', 'roof']);

function cellKey(x, y, z) {
  return `${x},${y},${z}`;
}

function axisFor(x, y, z) {
  const abs = [Math.abs(x), Math.abs(y), Math.abs(z)];
  const axis = abs[0] >= abs[1] && abs[0] >= abs[2] ? 0 : abs[1] >= abs[2] ? 1 : 2;
  return axis * 2 + ([x, y, z][axis] < 0 ? 1 : 0);
}

const DIRECTIONS = Array.from({ length: 6 }, (_, index) => {
  const axis = Math.floor(index / 2);
  const sign = index % 2 ? -1 : 1;
  const others = [0, 1, 2].filter((value) => value !== axis);
  const rays = [[0, 0], [-0.75, 0], [0.75, 0], [0, -0.75], [0, 0.75]];
  return rays.map(([u, v]) => {
    const ray = [0, 0, 0];
    ray[axis] = sign;
    ray[others[0]] = u;
    ray[others[1]] = v;
    return ray;
  });
});

/** Bounded, prototype-local surface occupancy for inexpensive cavity sampling. */
export function createArchitecturalOcclusionField(parts) {
  const cells = new Set();
  const add = (x, y, z) => cells.add(cellKey(Math.floor(x / CELL_SIZE), Math.floor(y / CELL_SIZE), Math.floor(z / CELL_SIZE)));
  const structural = parts.filter((part) => STRUCTURAL_SLOTS.has(part.slot));
  const vertexCount = structural.reduce((sum, part) => sum + (part.attributes.position?.array.length ?? 0) / 3, 0);
  const triangleCount = structural.reduce((sum, part) => sum + (part.index?.length ?? (part.attributes.position?.array.length ?? 0) / 3) / 3, 0);
  const vertexStride = Math.max(1, Math.ceil(vertexCount / SAMPLE_BUDGET));
  const triangleStride = Math.max(1, Math.ceil(triangleCount / SAMPLE_BUDGET));
  for (const part of structural) {
    const positions = part.attributes.position?.array;
    if (!positions) continue;
    for (let i = 0; i < positions.length; i += 3 * vertexStride) {
      add(positions[i], positions[i + 1], positions[i + 2]);
      if (cells.size > MAX_CELLS) return null;
    }
    const index = part.index;
    const count = index?.length ?? positions.length / 3;
    for (let i = 0; i + 2 < count; i += 3 * triangleStride) {
      const a = (index ? index[i] : i) * 3;
      const b = (index ? index[i + 1] : i + 1) * 3;
      const c = (index ? index[i + 2] : i + 2) * 3;
      add((positions[a] + positions[b] + positions[c]) / 3,
        (positions[a + 1] + positions[b + 1] + positions[c + 1]) / 3,
        (positions[a + 2] + positions[b + 2] + positions[c + 2]) / 3);
      for (const [p, q] of [[a, b], [b, c], [c, a]]) {
        const dx = positions[q] - positions[p], dy = positions[q + 1] - positions[p + 1], dz = positions[q + 2] - positions[p + 2];
        if (dx * dx + dy * dy + dz * dz > CELL_SIZE * CELL_SIZE * 4) {
          add(positions[p] + dx * 0.5, positions[p + 1] + dy * 0.5, positions[p + 2] + dz * 0.5);
        }
      }
      if (cells.size > MAX_CELLS) return null;
    }
  }
  const cache = new Map();
  return {
    sample(x, y, z, nx, ny, nz) {
      if (!Number.isFinite(nx + ny + nz) || Math.hypot(nx, ny, nz) < 0.5) return 1;
      const cx = Math.floor(x / CELL_SIZE), cy = Math.floor(y / CELL_SIZE), cz = Math.floor(z / CELL_SIZE);
      const axis = axisFor(nx, ny, nz);
      const key = `${cellKey(cx, cy, cz)}:${axis}`;
      if (cache.has(key)) return cache.get(key);
      let hits = 0;
      for (const ray of DIRECTIONS[axis]) {
        if (RAY_STEPS.some((step) => cells.has(cellKey(cx + Math.round(ray[0] * step),
          cy + Math.round(ray[1] * step), cz + Math.round(ray[2] * step))))) hits += 1;
      }
      const visibility = 1 - hits / DIRECTIONS[axis].length;
      if (cache.size < MAX_CELLS) cache.set(key, visibility);
      return visibility;
    },
  };
}
