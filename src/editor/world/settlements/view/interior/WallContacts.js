import { BOARD_LEVELS, BOARD_THICKNESS, SIDE_THICKNESS } from './RoomShelves.js';

/** Plaster receivers use board heights and timber seats, independent of movement solids. */
export function wallShelves(pieces, props, floor) {
  const scan = props?.props?.get('bookshelf-01');
  return pieces.filter(p => p.type === 'shelves').map(p => {
    const height = p.solid[4];
    const levels = scan ? scan.shelves.map(y => y * height / scan.size[1]) : BOARD_LEVELS.filter(y => y <= height);
    return { ...p, levels: levels.map(y => floor + y) };
  });
}

/** The space between boards admits light even though it blocks movement. */
export function shelfBlockers(pieces, shelves, floor) {
  const visual = pieces.filter(p => p.type !== 'shelves');
  for (const { solid: [x0, x1, z0, z1, height], levels } of shelves) {
    for (const z of [z0, z1 - SIDE_THICKNESS]) visual.push({ shelfPart: true, solid: [x0, x1, z, z + SIDE_THICKNESS, height] });
    for (const y of levels) {
      const bottom = Math.max(0, y - floor - BOARD_THICKNESS);
      visual.push({ shelfPart: true, solid: [x0, x1, z0, z1, y - floor - bottom], bottom });
    }
  }
  return visual;
}

function samples(start, end, cuts, spacing) {
  const points = [0];
  let previous = start;
  for (const cut of [...cuts, end].sort((a, b) => a - b)) {
    if (cut <= previous + 1e-6 || cut > end) continue;
    const steps = Math.ceil((cut - previous) / spacing);
    for (let i = 1; i < steps; i++) points.push((previous - start + (cut - previous) * i / steps) / (end - start));
    points.push((cut - start) / (end - start));
    previous = cut;
  }
  points[points.length - 1] = 1;
  return points;
}

export function panelContacts(settings, shelves, face, edges, base, top, frame) {
  const { reach, strength, spacing } = settings;
  const low = base + frame.rail / 2, high = top - frame.plate;
  const posts = edges.slice(1, -1);
  const local = shelves.filter(p => p.facing === face[0]);
  const heights = [low, low + reach, high - reach, high];
  for (const shelf of local) for (const y of shelf.levels) {
    if (y > low && y < high) heights.push(Math.max(low, y - reach), y, Math.min(high, y + reach));
  }
  const rows = samples(base, top, heights, spacing);
  const cuts = [];
  for (const s of posts) for (const sign of [-1, 1]) {
    const side = s + sign * frame.post / 2;
    cuts.push(side, side + sign * reach);
  }
  for (const { z0, z1 } of local) cuts.push(z0 - reach, z0, z1, z1 + reach);
  return {
    grid: (a, c) => ({ columns: samples(a, c, cuts, spacing), rows }),
    shade(point) {
      const s = face[0] ? point[2] : point[0], y = point[1];
      let gap = Math.min(y - low, high - y);
      for (const post of posts) gap = Math.min(gap, Math.abs(s - post) - frame.post / 2);
      for (const shelf of local) {
        const beyond = Math.max(0, shelf.z0 - s, s - shelf.z1);
        if (beyond >= reach) continue;
        for (const level of shelf.levels) gap = Math.min(gap, beyond ? Math.hypot(beyond, y - level) : Math.abs(y - level));
      }
      const t = Math.max(0, 1 - Math.max(0, gap) / reach);
      return 1 - strength * t * t;
    },
  };
}
