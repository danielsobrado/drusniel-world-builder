export const CAPACITY = 96;
export const ROWS = 3;
const GRID_LIMIT = 64;
const HEAT_LIMIT = 12;
const clamp = v => Math.max(0, Math.min(1, v));

// Walk the free cells once. Each destination shares the same predecessor tree.
export function trafficRoutes(shell, pieces, wing, settings) {
  const { x0, x1, inner, back, doorLeft, doorRight } = shell;
  const { cell, clearance } = settings;
  const nx = Math.min(GRID_LIMIT, Math.ceil((x1 - x0) / cell));
  const nz = Math.min(GRID_LIMIT, Math.ceil((inner - back) / cell));
  if (!(nx > 0 && nz > 0)) return [];
  const dx = (x1 - x0) / nx, dz = (inner - back) / nz;
  const door = (doorLeft + doorRight) / 2;
  const start = Math.max(0, Math.min(nx - 1, Math.floor((door - x0) / dx)));
  const x = i => x0 + (i % nx + 0.5) * dx;
  const z = i => inner - (Math.floor(i / nx) + 0.5) * dz;
  const goals = pieces.filter(p => p.solid).map(p => p.solid);
  const obstacles = wing ? [...goals, wing] : goals;
  const prev = new Int32Array(nx * nz).fill(-1);
  const queue = new Int32Array(prev.length);
  for (let i = 0; i < prev.length; i++) {
    const px = x(i), pz = z(i);
    if (obstacles.some(b => px > b[0] - clearance && px < b[1] + clearance
      && pz > b[2] - clearance && pz < b[3] + clearance)) prev[i] = -2;
  }
  if (prev[start] !== -1) return [];
  prev[start] = start;
  queue[0] = start;
  let end = 1;
  for (let j = 0; j < end; j++) {
    const i = queue[j];
    const col = i % nx;
    for (const next of [i + nx, col > 0 ? i - 1 : -1, col + 1 < nx ? i + 1 : -1, i - nx]) {
      if (prev[next] !== -1) continue;
      prev[next] = i;
      queue[end++] = next;
    }
  }
  const routes = [[door, inner, x(start), z(start)]];
  const used = new Set([start]);
  // Prefer long working faces over small props when the segment budget fills.
  const span = b => b[1] - b[0] + b[3] - b[2];
  const targets = goals.sort((a, b) => span(b) - span(a));
  if (!targets.length) targets.push([door, door, back, back]);
  for (const b of targets) {
    let best = Infinity, target = -1;
    for (let j = 0; j < end; j++) {
      const i = queue[j], px = x(i), pz = z(i);
      const dist = Math.max(b[0] - px, px - b[1], 0) ** 2 + Math.max(b[2] - pz, pz - b[3], 0) ** 2;
      if (dist < best) { target = i; best = dist; }
    }
    if (best > (clearance + Math.max(dx, dz) * 1.5) ** 2) continue;
    const path = [];
    while (!used.has(target)) {
      path.push(target);
      target = prev[target];
    }
    let last = target, direction;
    for (let j = path.length - 1; j >= 0; j--) {
      const next = path[j];
      used.add(next);
      if (next - last === direction) routes.at(-1).splice(2, 2, x(next), z(next));
      else routes.push([x(last), z(last), x(next), z(next)]);
      if (routes.length === CAPACITY) return routes;
      direction = next - last;
      last = next;
    }
  }
  return routes;
}

export function wearPlan(plan, recipe, shell, contacts, floor, settings) {
  const routes = trafficRoutes(shell, plan.pieces, plan.wing, settings);
  const heat = plan.lights.filter(l => !l.sky && l.at && l.strength > 0)
    .sort((a, b) => b.strength - a.strength).slice(0, HEAT_LIMIT)
    .map(l => [l.at[0], l.at[2], l.at[1], clamp(l.strength / 3)]);
  const bases = contacts?.bases ?? [];
  const feet = [];
  // Sample all supports before spending spare capacity on longer contours.
  for (let pass = 0; feet.length < CAPACITY; pass++) {
    const before = feet.length;
    for (const base of bases) {
      const p = base.points;
      if (pass * 2 >= p.length) continue;
      const i = 2 * (pass % 2 ? (p.length / 2 - 1 - (pass >> 1)) : pass >> 1);
      feet.push([p[i], p[i + 1], base.y - floor, 1]);
      if (feet.length === CAPACITY) break;
    }
    if (before === feet.length) break;
  }
  const data = new Float32Array(8 + 4 * (routes.length + feet.length + heat.length));
  data.set([routes.length, feet.length, heat.length, recipe.seed & 65535,
    clamp(recipe.moisture), clamp(recipe.dirt), clamp(recipe.wear), clamp(recipe.quality)]);
  let at = 8;
  for (const list of [routes, feet, heat]) for (const row of list) {
    data.set(row, at);
    at += 4;
  }
  return data;
}
