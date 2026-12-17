import { FaceLedger } from '../../../architecture/FaceLedger.js';
import { hashInts } from '../hashInts.js';

/**
 * Walls that were built and then left: what still stands of each is one description, from which its stones
 * (layWall) and its solids (wallSolids) are both worked out. Metres, in the workshop's frame: y up from the pad,
 * front toward +z. On a wall, `u` runs along it from its middle, `v` up and `d` in from its outer face.
 */

/** Height of one course of stone; a wall breaks off in whole courses. */
export const COURSE = 0.42;
/** Width of the steps a broken wall goes down by. */
const STEP = 0.62;
/** Least that stays standing of a breached wall. */
const STUB = COURSE * 2;
/** How unevenly it breaks: courses more or less from one step to the next. */
const RAGGED = 1.5;
/** Metres a pointed head keeps its full width for, as a share of its height. */
const SPRING = 0.58;

/** A straight wall whose outer face looks along `yaw` from (x, z). */
export const flatHost = ({ x, z }, yaw) => {
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  return { at: (u, v, d) => [x + cos * u - sin * d, v, z - sin * u - cos * d], yaw: () => yaw };
};
/** A round wall about the origin, `u` measured on its outer face from the front; it leans in by `batter` a metre up. */
export const roundHost = (radius, batter = 0) => ({
  at: (u, v, d) => { const angle = u / radius, r = radius - d - batter * Math.max(0, v); return [Math.sin(angle) * r, v, Math.cos(angle) * r]; },
  yaw: (u) => u / radius,
});

const chance = (seed, index) => hashInts(seed, index) / 0x100000000;

/**
 * @param {object} spec
 * @param {object} spec.host flatHost or roundHost
 * @param {number} spec.length along its outer face
 * @param {boolean} [spec.closed] it runs round and meets itself
 * @param {(u: number) => number} spec.built how high it was built
 * @param {{ at: number, width: number, down: number }[]} [spec.breaches] where it has fallen: its middle, its width and the share of the height that is gone
 * @param {object[]} [spec.asks] openings asked of FaceLedger, the first served first; `shut` ones are walled up
 * @param {number} spec.seed
 */
export function standingWall({ host, length, closed = false, built, thickness, breaches = [], asks = [], seed }) {
  const count = Math.max(1, Math.round(length / STEP)), step = length / count, fallen = [];
  for (let index = 0; index < count; index += 1) {
    const u = -length / 2 + step * (index + 0.5), full = built(u);
    let gone = 0;
    for (const { at, width, down } of breaches) {
      let away = Math.abs(u - at);
      if (closed) away = Math.min(away, length - away);
      if (away < width / 2) gone = Math.max(gone, full * down * Math.cos(away / width * Math.PI) ** 0.8 * (0.8 + chance(seed, index) * 0.4));
    }
    if (gone) gone += (chance(seed, index + count) - 0.5) * 2 * RAGGED * COURSE;
    const courses = Math.min(Math.floor((full - gone) / COURSE + 1e-6), Math.round(full / COURSE));
    fallen.push(gone ? Math.max(Math.min(STUB, full), courses * COURSE) : full);
  }
  const top = (u) => fallen[Math.max(0, Math.min(count - 1, Math.floor((u + length / 2) / step)))];
  const height = Math.max(...fallen), ledger = new FaceLedger({ width: length, height, closed });
  // What has fallen holds no window: a head needs a course of wall over it.
  fallen.forEach((stands, index) => { if (stands < height) ledger.build({ box: [-length / 2 + step * index, stands - COURSE, -length / 2 + step * (index + 1), height] }); });
  const openings = asks.map((ask) => { const made = ledger.cut(ask); return made && { ...made, shut: Boolean(ask.shut) }; }).filter(Boolean);
  return Object.freeze({ host, length, closed, thickness, step, count, top, height, openings });
}

/** Half the width of an opening at height `v`: straight jambs, then two arcs to a point. Null above and below it. */
export function halfWidthAt({ v: foot, width, height }, v) {
  const share = (v - foot) / height;
  if (share < 0 || share > 1) return null;
  return width / 2 * (share < SPRING ? 1 : Math.sqrt(Math.max(0, 1 - ((share - SPRING) / (1 - SPRING)) ** 1.7)));
}

/**
 * The stretches of a wall that stand between heights `low` and `high`, round what has fallen and round its openings.
 * On a round wall the last may run on over the wall's end.
 */
export function standingSpans({ length, closed, step, count, top, openings }, low, high) {
  let spans = [];
  for (let index = 0; index < count; index += 1) {
    const from = -length / 2 + step * index;
    if (top(from + step / 2) < high - 0.01) continue;
    if (spans.length && spans.at(-1)[1] > from - 1e-6) spans.at(-1)[1] = from + step;
    else spans.push([from, from + step]);
  }
  for (const opening of openings) {
    const half = halfWidthAt(opening, (low + high) / 2);
    if (half === null) continue;
    spans = spans.flatMap(([from, to]) => [[from, Math.min(to, opening.u - half)], [Math.max(from, opening.u + half), to]]).filter(([from, to]) => to - from > 0.02);
  }
  if (!closed || spans.length < 2 || spans[0][0] > -length / 2 + 1e-6 || spans.at(-1)[1] < length / 2 - 1e-6) return spans;
  const [[, first], ...rest] = spans, [last] = rest.pop();
  return [...rest, [last, first + length]];
}

/** Solids of a wall as it stands, its doorways open: boxes in the mesh's frame. */
export function wallSolids(wall) {
  const { host, length, thickness, step, count, top, openings } = wall, doors = openings.filter(({ kind, shut }) => kind === 'door' && !shut);
  const edges = [...Array.from({ length: count + 1 }, (_, index) => -length / 2 + step * index), ...doors.flatMap(({ u, width }) => [u - width / 2, u + width / 2])]
    .sort((a, b) => a - b).filter((edge, index, all) => !index || edge - all[index - 1] > 1e-3);
  return edges.slice(1).flatMap((to, index) => {
    const from = edges[index], u = (from + to) / 2, stands = top(u), door = doors.find((opening) => Math.abs(u - opening.u) < opening.width / 2);
    const foot = door ? door.v + door.height : 0;
    if (stands - foot < 0.2) return [];
    // Measured half way in: on a round wall that is less than along its face.
    const [x, , z] = host.at(u, 0, thickness / 2), [[ax, , az], [bx, , bz]] = [from, to].map((edge) => host.at(edge, 0, thickness / 2));
    return [{ x, z, y: foot, yaw: host.yaw(u), width: Math.hypot(bx - ax, bz - az) + 0.02, depth: thickness, height: stands - foot }];
  });
}
