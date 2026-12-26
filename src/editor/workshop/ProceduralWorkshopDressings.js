import { createRandom, mixSeed } from './ProceduralRandom.js';
import { stackCourses } from './ProceduralWorkshopCoursePacker.js';
import { addHewnStone } from './ProceduralWorkshopHewnStone.js';

/**
 * The dressed stones that hold a wall together: its corners, and the jambs, arch or lintel and sill of an opening.
 *
 * Every plan here is data, `{ x, y, corners, roll, proud }` in the plane of the wall. No two stones are alike: courses
 * differ in height, long stones alternate with short ones, and an arch's stones in width and in reach. What faces the
 * opening stays on its line, and what faces the wall is as ragged as the mason left it.
 */

/** Joint left round every stone, metres. */
const JOINT = 0.012;
/** Height a jamb or corner course aims at. */
const COURSE = 0.5;
/** Reach over the wall of long and short jamb stones, as shares of the dressing's thickness. */
const LONG = 1.6, SHORT = 0.95;
/** Aimed width of an arch stone at its middle, as a share of the thickness. */
const VOUSSOIR = 1.02;
/** The keystone's reach, as a share of the thickness, and the least thickness a dressing is cut to, metres. */
const KEYSTONE = 1.42, LEAST = 0.12;
/** How far one stone may stand prouder than another, metres. */
const PROUD = 0.045;

/** How broad the dressed stones round an opening are: a gate's are half a metre. */
export const dressingThickness = (width) => Math.min(0.52, 0.15 + width * 0.13);

const uneven = (random, spread) => 1 + (random() - 0.5) * 2 * spread;

/** `count` shares of 1, each up to `spread` off the mean. */
function shares(count, spread, random, weigh = () => 1) {
  const weights = Array.from({ length: count }, (_, index) => weigh(index) * uneven(random, spread));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let from = 0;
  return weights.map((weight) => {
    const share = { from, to: from + weight / total };
    from = share.to;
    return share;
  });
}

/** A stone over a rectangle, with a joint round it and edges a little out of true except along `true` sides. */
function block(x0, x1, y0, y1, random, { left = true, right = true } = {}) {
  const x = (x0 + x1) / 2, y = (y0 + y1) / 2, halfWidth = (x1 - x0) / 2, halfHeight = (y1 - y0) / 2 - JOINT / 2;
  const lean = (ragged) => (ragged ? random() * Math.min(0.05, halfWidth * 0.16) : 0);
  const bed = () => random() * Math.min(0.022, halfHeight * 0.12);
  return { x, y, roll: 0, proud: random() * PROUD, corners: [
    [-halfWidth + lean(left), -halfHeight + bed()], [halfWidth - lean(right), -halfHeight + bed()],
    [halfWidth - lean(right), halfHeight - bed()], [-halfWidth + lean(left), halfHeight - bed()],
  ] };
}

/** The stones up both sides of an opening, long and short by turns, the two sides out of step. */
export function jambStones({ centerX, bottom, width, springHeight }, thickness, random) {
  const stones = [], count = Math.max(1, Math.round(springHeight / Math.min(COURSE, thickness * 1.7)));
  for (const side of [-1, 1]) {
    shares(count, 0.3, random).forEach(({ from, to }, row) => {
      const reach = thickness * ((row + (side > 0 ? 1 : 0)) % 2 ? LONG : SHORT) * uneven(random, 0.12);
      const inner = centerX + side * width / 2, outer = inner + side * reach;
      stones.push(block(Math.min(inner, outer), Math.max(inner, outer), bottom + from * springHeight, bottom + to * springHeight, random,
        { left: side < 0, right: side > 0 }));
    });
  }
  return stones;
}

/** An arch of wedges, odd in number: each as broad and as long as it came, the keystone the greatest. */
export function archStones({ centerX, bottom, springHeight, radius }, thickness, random) {
  const middle = radius + thickness / 2, count = Math.max(5, 2 * Math.round(Math.PI * middle / (thickness * VOUSSOIR) / 2 - 0.5) + 1);
  const key = (count - 1) / 2, springY = bottom + springHeight;
  return shares(count, 0.24, random, (index) => (index === key ? 1.2 : 1)).map(({ from, to }, index) => {
    const angle = Math.PI * (from + to) / 2, half = Math.PI * (to - from) / 2;
    const reach = thickness * (index === key ? KEYSTONE : 0.92 + random() * 0.4), inner = radius / Math.cos(half * 0.6), outer = radius + reach;
    const foot = Math.sin(half) * inner - JOINT / 2, head = Math.sin(half) * outer - JOINT / 2, centre = (inner + outer) / 2, tall = (outer - inner) / 2;
    const slope = (random() - 0.5) * tall * 0.22;
    return { x: centerX + Math.cos(angle) * centre, y: springY + Math.sin(angle) * centre, roll: angle - Math.PI / 2,
      proud: random() * PROUD + (index === key ? 0.03 : 0),
      corners: [[-foot, -tall], [foot, -tall], [head, tall - Math.max(0, slope)], [-head, tall + Math.min(0, slope)]] };
  });
}

/** A lintel of an odd number of stones that lean on each other, with the middle one standing up through it. */
export function lintelStones({ centerX, y, width }, thickness, random) {
  const span = width + thickness * 1.7, count = Math.max(3, 2 * Math.round(span / (thickness * 1.5) / 2 - 0.5) + 1), key = (count - 1) / 2;
  return shares(count, 0.26, random).map(({ from, to }, index) => {
    const tall = thickness * (index === key ? 1.3 : uneven(random, 0.13));
    const stone = block(centerX - span / 2 + from * span + JOINT / 2, centerX - span / 2 + to * span - JOINT / 2, y, y + tall, random,
      { left: index === 0, right: index === count - 1 });
    // The joints splay out from the middle, as they must to carry anything.
    const splay = (edge) => (edge - key - 0.5) / count * thickness * 0.5;
    const [, , headRight, headLeft] = stone.corners;
    if (index > 0) { headLeft[0] += splay(index); stone.corners[0][0] -= splay(index) * 0.3; }
    if (index < count - 1) { headRight[0] += splay(index + 1); stone.corners[1][0] -= splay(index + 1) * 0.3; }
    return { ...stone, proud: stone.proud + (index === key ? 0.025 : 0) };
  });
}

/** The sill the jambs stand on: two or three slabs, proud of the wall so that rain drips clear of it. */
export function sillStones({ centerX, bottom, width }, thickness, random) {
  const span = width + thickness * 2.2, height = Math.min(0.2, thickness * 0.72);
  return shares(span > 1.5 ? 3 : 2, 0.24, random).map(({ from, to }) => {
    const stone = block(centerX - span / 2 + from * span + JOINT / 2, centerX - span / 2 + to * span - JOINT / 2, bottom - height, bottom, random);
    return { ...stone, proud: stone.proud * 0.6 + 0.06 };
  });
}

/** One course of long stones along a wall from `from` to `to`, no two of a length. */
export function courseStones({ from, to, y0, y1 }, random) {
  const span = to - from;
  return shares(Math.max(1, Math.round(span / 0.72)), 0.34, random).map((share) => (
    block(from + share.from * span + JOINT / 2, from + share.to * span - JOINT / 2, y0, y1, random)));
}

/**
 * All the stones round one opening: `rectangular` ones get a lintel, the others an arch. Where something lies close
 * over it, `ceiling` keeps the keystone under it.
 */
export function openingStones(opening, random, { sill = !opening.door, ceiling = Infinity } = {}) {
  const room = ceiling - opening.bottom - opening.springHeight - (opening.radius ?? 0);
  const thickness = Math.max(LEAST, Math.min(dressingThickness(opening.width), room / KEYSTONE));
  const square = opening.rectangular || !(opening.radius > 0.05);
  const straight = square ? { ...opening, springHeight: opening.springHeight + opening.radius } : opening;
  return [
    ...jambStones(straight, thickness, random),
    ...(square ? lintelStones({ ...opening, y: opening.bottom + straight.springHeight }, thickness, random) : archStones(opening, thickness, random)),
    ...(sill ? sillStones(opening, thickness, random) : []),
  ];
}

/**
 * Lays a plan's stones. `place(x, y, roll, proud)` gives a stone's `position` and `rotation`; `closed` closes
 * their backs, for a passage that shows them.
 */
export function layDressings(target, recipe, stones, { depth, place, seedOffset, closed = false, ageing = null, height = recipe.height }) {
  stones.forEach(({ x, y, corners, roll, proud }, index) => {
    const stableIndex = seedOffset * 10000 + index, width = corners[2][0] - corners[3][0], tall = corners[2][1] - corners[1][1];
    addHewnStone(target, recipe, { corners, depth: depth + proud, ...place(x, y, roll, proud) }, stableIndex,
      { closed, heightRatio: Math.max(0, Math.min(1, y / height)), aged: ageing?.({ index: stableIndex, width, height: tall, u: x, v: y }) });
  });
}

/**
 * The stones of one corner, in courses of uneven height that turn their long side to one wall and then to the other.
 *
 * @param {{ corner: number[], yaw?: number, side: number, y0?: number, height: number, long?: number, short?: number,
 *   proud?: number, seedOffset: number, phase?: number, ageing?: ?Function }} options `corner` is where the two faces meet
 *   (world x, z), `yaw` turns to the wall the stones face, and `side`, -1 or 1, is the end of that wall they stand at
 */
export function layCorner(target, recipe, { corner, yaw = 0, side, y0 = 0, height, long = 0.8, short = 0.5, proud = 0.09, seedOffset, phase = 0, ageing = null }) {
  const random = createRandom(mixSeed(recipe.seed ^ 0x51de, seedOffset)), courses = stackCourses(height, COURSE * 1.08, random);
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  courses.forEach((course, row) => {
    const foot = row === 0, turned = (row + phase) % 2 === 0, grown = foot ? 1.14 : 1;
    const length = (turned ? long : short) * uneven(random, 0.13) * grown, depth = (turned ? short : long) * uneven(random, 0.13) * grown;
    const out = proud * (0.62 + random() * 0.6) + (foot ? 0.035 : 0), index = seedOffset * 10000 + row, y = y0 + course.y;
    const stone = block(-length / 2, length / 2, -course.height / 2, course.height / 2, random);
    const x = side * (out - length / 2), z = out - depth / 2;
    addHewnStone(target, recipe, {
      corners: stone.corners, depth,
      position: [corner[0] + cos * x + sin * z, y, corner[1] - sin * x + cos * z],
      rotation: [0, yaw + (random() - 0.5) * 0.05, 0],
    }, index, { wraps: true, heightRatio: row / courses.length, aged: ageing?.({ index, width: length, height: course.height, u: corner[0] + corner[1], v: y }) });
  });
}
