import { createRandom, mixSeed } from '../ProceduralRandom.js';
import { courseStones, layCorner, layDressings } from '../ProceduralWorkshopDressings.js';
import { boxFacades, facadePoint } from './HouseFacade.js';

/** Which side closes a wall at its left and at its right end, seen from outside. */
const NEIGHBOURS = Object.freeze({ front: ['left', 'right'], back: ['right', 'left'], right: ['front', 'back'], left: ['back', 'front'] });
const ACROSS = new Set(['front', 'back']);
/** How far a course of stone stands out of the wall and reaches into it, metres. */
const COURSE_PROUD = 0.12, COURSE_BED = 0.16;

/**
 * Corner stones at the ends of a wall, each one block that turns the corner. The front and back walls carry them;
 * a side wall does only where the wall it should meet is not built. `sink` takes them below the ground line.
 */
export function layQuoins(kit, facade, { sink = 0, sides, reach = 0.78 }) {
  const y0 = facade.y0 - sink;
  const long = Math.min(reach, facade.length * 0.3);
  for (const end of [0, 1]) {
    if (!ACROSS.has(facade.side) && sides.includes(NEIGHBOURS[facade.side][end])) continue;
    const [x, , z] = facadePoint(facade, end * facade.length, 0, 0), stones = [];
    layCorner(stones, kit.recipe, {
      corner: [x, z], yaw: facade.yaw, side: end ? 1 : -1, y0, height: facade.y1 - y0, long, short: long * 0.62,
      proud: 0.085, seedOffset: kit.seedOffset(), phase: end,
    });
    kit.addAll('stone', stones);
  }
}

/** The stretches of [from, to] that no `[start, end]` of `gaps` covers. */
function stretches(from, to, gaps) {
  const result = [];
  let start = from;
  for (const [a, b] of [...gaps].sort((left, right) => left[0] - right[0])) {
    if (a > start) result.push([start, a]);
    start = Math.max(start, b);
  }
  if (to > start) result.push([start, to]);
  return result.filter(([a, b]) => b - a > 0.15);
}

/**
 * A course of long uneven stones round the built `sides` of a box, standing proud of its walls: the string course at a
 * floor, or the footing of a rendered wall. `gapsOf(side)` gives the stretches of a side to leave open, for doorways.
 */
export function layStoneCourse(kit, box, { y0, y1, sides, gapsOf = () => [] }) {
  const facades = boxFacades(box);
  for (const side of sides) {
    const facade = facades[side], seedOffset = kit.seedOffset(), stones = [];
    // The front and back turn the corner; the sides run between them.
    const [startClosed, endClosed] = NEIGHBOURS[side].map((neighbour) => sides.includes(neighbour));
    const end = (closed) => (ACROSS.has(side) ? COURSE_PROUD : closed ? -COURSE_BED : 0);
    const random = createRandom(mixSeed(kit.recipe.seed, seedOffset));
    const plan = stretches(-end(startClosed), facade.length + end(endClosed), gapsOf(side, facade))
      .flatMap(([from, to]) => courseStones({ from, to, y0, y1 }, random));
    layDressings(stones, kit.recipe, plan, {
      depth: COURSE_BED + COURSE_PROUD, seedOffset, height: Math.max(1, y1),
      place: (u, y, roll, proud) => ({ position: facadePoint(facade, u, y, (COURSE_PROUD + proud - COURSE_BED) / 2), rotation: [0, facade.yaw, 0] }),
    });
    kit.addAll('stone', stones);
  }
}
