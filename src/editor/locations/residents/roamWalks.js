import { Walks } from './Walks.js';

/** Metres between points and how near an edge or a wall one walks: for open ground, and for tunnels too narrow for that. */
const SPACINGS = Object.freeze([{ pitch: 1.7, margin: 0.45 }, { pitch: 0.8, margin: 0.2 }]);
/** Points from which a place counts as walked through, and the most it gets. */
const ENOUGH = 80, MOST = 1300;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const AROUND = [...SIDES, [1, 1], [1, -1], [-1, 1], [-1, -1]];

/**
 * Ways through a place about which nothing is known but where the player can walk: points spread from the entry over all
 * the ground that can be reached from it.
 * @param {import('../LocationNav.js').LocationNav} nav
 * @param {{ x: number, y: number, z: number }} entry
 */
export function roamWalks(nav, entry) {
  let walks = null;
  for (const spacing of SPACINGS) {
    walks = spread(nav, entry, spacing);
    if (walks.points.length >= ENOUGH) break;
  }
  return walks;
}

function spread(nav, entry, { pitch, margin }) {
  const walks = new Walks(nav), found = new Map(), keyOf = (i, k, y) => `${i},${k},${Math.round(y / 2)}`;
  const roomy = (x, z, y) => SIDES.every(([dx, dz]) => nav.standAt(x + dx * margin, z + dz * margin, y + 0.3) !== null);
  const visit = (i, k, near) => {
    const x = entry.x + i * pitch, z = entry.z + k * pitch, y = nav.standAt(x, z, near + 0.4);
    if (y === null || Math.abs(y - near) > 1.2 || !roomy(x, z, y)) return -1;
    const key = keyOf(i, k, y);
    if (found.has(key)) return found.get(key);
    const index = walks.add({ x, y, z });
    found.set(key, index);
    if (index >= 0) open.push([i, k, index]);
    return index;
  };
  const open = [];
  visit(0, 0, entry.y);
  for (const [i, k, index] of open) {
    if (walks.points.length >= MOST) break;
    for (const [di, dk] of AROUND) walks.join(index, visit(i + di, k + dk, walks.points[index].y));
  }
  return walks;
}
