import { flat, lerp, outline, outside } from './cavernGeometry.js';

/** Where a place may reach, inside the volume's shell of rock. */
const LIMIT = { x: 62, back: -131, front: -12 };
const APART = 2;
const STEEPEST = 0.72;
const LONGEST = 44;
/** Room over a road, and under it down to the roofs of what it crosses. */
const HEADROOM = 9, ROOFS = 15;

/**
 * What is wrong with a plan: places that overlap or leave the cavern, and roads that are too
 * steep, too long or run through something. An empty list is a city that can be walked.
 */
export function cavernFaults({ ledge, market, districts, roads }) {
  const faults = [];
  const places = [ledge, market, ...districts];
  const name = place => place.role ?? (place === ledge ? 'ledge' : 'market');
  const outlines = places.map(place => outline(place));
  for (const [i, place] of places.entries()) {
    if (place !== ledge && outlines[i].some(({ x, z }) => Math.abs(x) > LIMIT.x || z < LIMIT.back || z > LIMIT.front)) faults.push(`${name(place)} leaves the cavern`);
    for (let j = 0; j < i; j += 1) {
      if (outlines[i].some(p => outside(places[j], p.x, p.z) < APART) || outlines[j].some(p => outside(place, p.x, p.z) < APART)) {
        faults.push(`${name(place)} overlaps ${name(places[j])}`);
      }
    }
  }
  for (const { from, to, width } of roads) {
    const length = flat(from, to);
    if (length > LONGEST || length < 3) faults.push(`road ${length.toFixed(0)} m long`);
    if (Math.abs(to.y - from.y) > length * STEEPEST) faults.push('road too steep');
    for (let i = 1; i < 20; i += 1) {
      const p = lerp(from, to, i / 20);
      for (const place of places) {
        if (outside(place, from.x, from.z) < 0.5 || outside(place, to.x, to.z) < 0.5) continue;
        if (outside(place, p.x, p.z) < width / 2 + 0.5 && place.at.y < p.y + HEADROOM && place.at.y + ROOFS > p.y) faults.push(`road runs through ${name(place)}`);
      }
    }
  }
  for (const [i, a] of roads.entries()) for (const b of roads.slice(0, i)) {
    for (let s = 2; s < 19; s += 1) for (let t = 2; t < 19; t += 1) {
      const p = lerp(a.from, a.to, s / 20), q = lerp(b.from, b.to, t / 20);
      if (flat(p, q) < (a.width + b.width) / 2 && Math.abs(p.y - q.y) < HEADROOM) { faults.push('roads cross'); s = t = 99; }
    }
  }
  return [...new Set(faults)];
}
