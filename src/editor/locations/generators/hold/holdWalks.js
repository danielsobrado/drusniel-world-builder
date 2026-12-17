import { Walks } from '../../residents/Walks.js';

/** Two ways closer than this meet, and their ends are joined over a gap this wide: streets stop short of the corners. */
const MEET = 0.45, GAP = 2.6;

/** Where along `a` it meets `b`, as a share of its length: where they cross, or where `b` ends on it. */
function meetings(a, b) {
  const ax = a.to.x - a.from.x, az = a.to.z - a.from.z, bx = b.to.x - b.from.x, bz = b.to.z - b.from.z, shares = [];
  const cross = ax * bz - az * bx, dx = b.from.x - a.from.x, dz = b.from.z - a.from.z;
  if (Math.abs(cross) > 1e-6) {
    const t = (dx * bz - dz * bx) / cross, u = (dx * az - dz * ax) / cross;
    if (t > 0 && t < 1 && u > 0 && u < 1) shares.push(t);
  }
  for (const end of [b.from, b.to]) {
    const t = ((end.x - a.from.x) * ax + (end.z - a.from.z) * az) / (ax * ax + az * az);
    if (t > 0 && t < 1 && Math.hypot(a.from.x + ax * t - end.x, a.from.z + az * t - end.z) < MEET) shares.push(t);
  }
  return shares;
}

/** The streets of a hold as ways to walk, floor by floor; its people do not take the flights. */
export function holdWalks({ levels, ways, crossing }, nav) {
  const walks = new Walks(nav), lines = [...ways.filter(({ walk }) => walk), ...(crossing ? [crossing] : [])];
  for (const { y } of levels) {
    const own = lines.filter(({ from }) => Math.abs(from.y - y) < 1);
    for (const line of own) walks.lay(line.from, line.to, own.filter((other) => other !== line).flatMap((other) => meetings(line, other)), MEET);
  }
  for (const [index, links] of walks.links.entries()) {
    if (links.length !== 1) continue;
    const near = walks.points.map((point, other) => ({ other, away: Math.hypot(point.x - walks.points[index].x, point.z - walks.points[index].z), level: Math.abs(point.y - walks.points[index].y) < 1 }))
      .filter(({ other, away, level }) => level && away < GAP && other !== index && !links.includes(other) && !walks.links[links[0]].includes(other))
      .sort((a, b) => a.away - b.away);
    near.some(({ other }) => walks.join(index, other));
  }
  return walks;
}
