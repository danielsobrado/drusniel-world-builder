/**
 * Where the stones of one course may lie: the stretches a wall's openings leave,
 * on a flat face or right round a tower. Pure data, no Three.js.
 */

const TAU = Math.PI * 2;
/** An opening that only grazes a course by less than this does not cut it, metres. */
const GRAZE = 0.02;
/** Least share of its height a course keeps when its bed is moved to a sill or a crown. */
const MIN_COURSE_SHARE = 0.55;

/** Width of the dressed stones laid round an arched opening. */
export const archTrimThickness = (width) => Math.max(0.2, width * 0.11);
/** How far courses stop short of an opening: hidden behind its dressed stones, clear of its void. */
const setBack = (opening) => archTrimThickness(opening.width) * 0.4;

const crownOf = (opening) => opening.bottom + opening.springHeight + opening.radius + setBack(opening);

/** Half the width courses leave free at height `y`; 0 above and below the opening. */
function clearHalfWidth(opening, y) {
  if (y < opening.bottom - 1e-9 || y > crownOf(opening) + 1e-9) return 0;
  const back = setBack(opening), rise = y - opening.bottom - opening.springHeight;
  if (opening.rectangular || rise <= 0) return opening.width / 2 + back;
  return Math.sqrt(Math.max(0, (opening.radius + back) ** 2 - rise ** 2));
}

/** Moves the nearest bed joint to each sill and crown, so that no course is half in an opening. */
export function bedAtOpenings(courses, openings) {
  const beds = [courses[0].y - courses[0].height / 2, ...courses.map(({ y, height }) => y + height / 2)];
  const least = (beds.at(-1) - beds[0]) / courses.length * MIN_COURSE_SHARE;
  const taken = new Set([0, beds.length - 1]);
  for (const level of openings.flatMap((opening) => [opening.bottom, crownOf(opening)])) {
    let nearest = -1;
    for (let index = 1; index < beds.length - 1; index += 1) {
      if (!taken.has(index) && (nearest < 0 || Math.abs(beds[index] - level) < Math.abs(beds[nearest] - level))) nearest = index;
    }
    if (nearest < 0 || level - beds[nearest - 1] < least || beds[nearest + 1] - level < least) continue;
    beds[nearest] = level;
    taken.add(nearest);
  }
  return courses.map((_, index) => ({ y: (beds[index] + beds[index + 1]) / 2, height: beds[index + 1] - beds[index] }));
}

/**
 * The runs of the course between `low` and `high`, each `{ start, end, before, after }`: `before` and `after` are the
 * openings it stops at, if any. A run never reaches into an opening; `runEdge` says how much further its end may go
 * at one height, which is what lets a stone be cut to an arch. With `ring`, `width` is the way round a tower: a run
 * may pass its far side, and a course without openings closes on itself at `phase`.
 */
export function fittedRuns({ width, low, high, openings, ring = false, phase = 0 }) {
  const cuts = [];
  for (const opening of openings) {
    const from = Math.max(low, opening.bottom), to = Math.min(high, crownOf(opening));
    if (to - from < GRAZE) continue;
    const half = Math.max(clearHalfWidth(opening, from), clearHalfWidth(opening, to));
    cuts.push({ start: opening.centerX - half, end: opening.centerX + half, opening });
  }
  cuts.sort((a, b) => a.start - b.start);
  if (ring && cuts.length === 0) return [{ start: phase, end: phase + width, before: null, after: null }];
  // Round a tower, what follows the last opening is the first one again.
  const stops = ring ? [...cuts.slice(1), { ...cuts[0], start: cuts[0].start + width, end: cuts[0].end + width }]
    : [...cuts, { start: width / 2, end: width / 2, opening: null }];
  let cursor = ring ? cuts[0].end : -width / 2, before = ring ? cuts[0].opening : null;
  const runs = [];
  for (const { start, end, opening } of stops) {
    if (start > cursor) runs.push({ start: cursor, end: start, before, after: opening });
    if (end > cursor) [cursor, before] = [end, opening];
  }
  return runs;
}

/** How far a run ending at `edge` beside `opening` may go on at height `y`: at most `reach`, up to the arch. */
export function runEdge(edge, opening, y, { side, low, high, reach = 0.6 }) {
  if (!opening) return edge;
  const from = Math.max(low, opening.bottom), to = Math.min(high, crownOf(opening));
  const widest = Math.max(clearHalfWidth(opening, from), clearHalfWidth(opening, to));
  const here = clearHalfWidth(opening, Math.min(to, Math.max(from, y)));
  return edge + side * Math.min(reach, Math.max(0, widest - here));
}

/** The openings of a round host as they lie along its face, `radius` out. */
export function unrolledOpenings(openings, radius) {
  return openings.map((opening) => {
    const angle = Math.atan2(Math.sin(opening.angle ?? 0), Math.cos(opening.angle ?? 0));
    return { ...opening, centerX: angle * radius };
  });
}

/** Joints of the course below that lie inside a run, taking the ring's full turns into account. */
export function jointsWithin(joints, { start, end }, ringWidth = 0) {
  if (!ringWidth) return joints.filter((joint) => joint > start && joint < end);
  return joints.map((joint) => joint + Math.ceil((start - joint) / ringWidth) * ringWidth)
    .filter((joint) => joint > start && joint < end);
}

export const ringLength = (radius) => TAU * radius;
