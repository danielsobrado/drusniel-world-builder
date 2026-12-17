import { createRng } from '../../gen/noise.js';
import { roomFor } from '../cavern/carved/roomPlan.js';
import { alongOf, movedBack, onWall, wallsOf } from './holdGeometry.js';

/** Metres: how far apart the terraces are in height, how deep each is, and where the cut begins before the gate hall. */
export const RISE = 7, TREAD = 5.8, MOUTH = -14;
/** Bare wall over the topmost terrace's homes, up to the open mountain. */
export const BROW = 13;
/** The squared part of a light well ends this far under the lip of the cut; above it the rock is rough. */
const WELL_HEAD = 5;
/** Which walls of the outline are which. */
const LEFT = 1, END = 3, RIGHT = 5, ENTRY = 7;
/** Flights: their run and landing along the wall, how far they stand out from it, and how much wall they take. */
export const FLIGHT = Object.freeze({ run: 11.4, landing: 2.6, width: 2.2, out: 1.3, room: 0.7 });
export const BRIDGE = Object.freeze({ width: 3.4, room: 3.1 });
/** Homes: their width, the rock between two of them, and what they keep from a corner of the cut. */
const HOME = Object.freeze({ width: [5.3, 6.1], gap: 1, corner: 2.4, height: [5.3, 6.1], top: [5.6, 9.2] });
const FORGE_WIDTH = 7.4;
/** Buttresses left standing on bare wall: how wide, the bare wall one needs, and how far apart they are. */
const BUTTRESS = Object.freeze({ width: 1.1, room: 2, pitch: 3.6 });
/** The street that runs past the doors of a terrace, and of the floor: metres out from the wall, and its width. */
const STREET = Object.freeze({ floor: 4.2, terrace: 3.3, width: 1.7 });
const AVENUE = 4.6, PATH = 1.5;

/** The shapes a hold is cut in: how many homes suit it, half its width at its mouth and at its end, the corners cut off there, and its length. */
const SHAPES = Object.freeze([
  { name: 'avenue', homes: [16, 99], near: [12, 13], far: [12, 13.5], nearCorner: 4, farCorner: 4, length: [56, 78] },
  { name: 'court', homes: [0, 24], near: [21.5, 23], far: [21.5, 23], nearCorner: 13, farCorner: 13, length: [50, 58] },
  { name: 'fan', homes: [0, 99], near: [12, 13], far: [18, 20.5], nearCorner: 4, farCorner: 9, length: [50, 72] },
]);

/** Stretches of a wall between its corners that nothing has taken yet. */
function openStretches(length, taken, corner = HOME.corner) {
  const limit = length / 2 - corner, stretches = [];
  let from = -limit;
  for (const [start, end] of [...taken].sort((a, b) => a[0] - b[0])) {
    if (start > from) stretches.push([from, Math.min(start, limit)]);
    from = Math.max(from, end);
  }
  if (from < limit) stretches.push([from, limit]);
  return stretches;
}

/** Fronts side by side along a stretch, spread evenly over it. */
function frontsIn([from, to], widthOf) {
  const widths = [];
  for (let used = 0; ;) {
    const width = widthOf(widths.length);
    if (used + width > to - from) break;
    widths.push(width);
    used += width + HOME.gap;
  }
  const bare = to - from - widths.reduce((sum, width) => sum + width, 0), gaps = widths.length - 1;
  const ends = Math.min(bare / (gaps + 2), (bare - gaps * HOME.gap) / 2), gap = gaps ? (bare - ends * 2) / gaps : 0;
  let at = from + ends - gap;
  return widths.map((width) => { at += gap + width; return { along: at - width / 2, width }; });
}

/**
 * Where everything in a hold is. One great cut lies open to the sky; its long walls step back in terraces, so that the
 * sun gets down to every street; the gate hall is at one end and the council hall at the other.
 *
 * @param {{ homes: number, levels: number, forges: number, stalls: number }} programme (holdProgramme)
 * @param {number} seed
 */
export function planHold(programme, seed) {
  const roll = createRng(seed), r = ([lo, hi]) => lo + (hi - lo) * roll();
  const suited = SHAPES.filter(({ homes: [least, most] }) => programme.homes >= least && programme.homes <= most), shape = suited[Math.floor(roll() * suited.length)];
  // The more people, the longer the cut.
  const near = r(shape.near), far = r(shape.far), [short, long] = shape.length, length = short + (long - short) * Math.min(1, Math.max(0, (programme.homes - 12) / 26 + roll() * 0.3 - 0.15)), end = MOUTH - length, { nearCorner: a, farCorner: c } = shape;
  const walls = wallsOf([[-(near - a), MOUTH], [-near, MOUTH - a], [-far, end + c], [-(far - c), end], [far - c, end], [far, end + c], [near, MOUTH - a], [near - a, MOUTH]], [END, ENTRY]);
  const levels = Array.from({ length: programme.levels }, (_, index) => ({ index, y: index * RISE, back: index * TREAD, walls: movedBack(walls, index * TREAD) }));

  const flights = levels.slice(0, -1).flatMap(({ index, y, walls: own }) => [LEFT, RIGHT].map((side) => {
    const wall = own[side], long = FLIGHT.run + FLIGHT.landing, flip = (index + (side === LEFT ? 0 : 1)) % 2 ? 1 : -1;
    const reach = wall.length / 2 - HOME.corner + 1.6;
    // Up from one end of the wall toward its middle, the other way on the next floor.
    const foot = flip * -reach, head = foot + flip * FLIGHT.run;
    return { level: index, wall, foot, head, flip, y, span: [Math.min(foot, foot + flip * long), Math.max(foot, foot + flip * long)] };
  }));

  // Over a long cut the first terraces are joined across.
  let crossing = null;
  if (shape.name !== 'court') {
    const z = MOUTH - length * (0.42 + roll() * 0.16), [left, right] = [LEFT, RIGHT].map((side) => levels[0].walls[side]);
    const spot = (wall) => { const t = (z - wall.middle[1]) / wall.axis[1]; return onWall(wall, t, 0.9, RISE); };
    crossing = { from: spot(left), to: spot(right), width: BRIDGE.width, spans: 3 };
  }

  const homes = [], buttresses = [], front = (level, wall, along, home) => ({ type: 'front', yaw: wall.yaw, at: onWall(wall, along, -0.35, level.y), level: level.index, wall: wall.index, along, rock: { wide: home.width / 2 + 0.3, deep: 8, over: RISE - home.height - 0.5 }, ...home });
  let forges = programme.forges;
  const wanted = [];
  for (const level of levels) {
    const top = level.index === levels.length - 1;
    for (const wall of level.walls) {
      if (wall.sheer || wall.length < HOME.corner * 2 + HOME.width[0]) continue;
      const taken = flights.filter((flight) => flight.level === level.index && flight.wall === wall).map(({ span }) => [span[0] - FLIGHT.room, span[1] + FLIGHT.room]);
      if (crossing && level.index === 0 && (wall.index === LEFT || wall.index === RIGHT)) {
        const at = alongOf(wall, crossing[wall.index === LEFT ? 'from' : 'to']);
        taken.push([at - BRIDGE.room, at + BRIDGE.room]);
      }
      for (const stretch of openStretches(wall.length, taken)) {
        // The first home of a stretch on the floor may be a forge, which needs more wall.
        const forge = level.index === 0 && forges > 0 && stretch[1] - stretch[0] >= FORGE_WIDTH;
        const placed = frontsIn(stretch, (index) => (forge && index === 0 ? FORGE_WIDTH : r(HOME.width)));
        placed.forEach(({ along, width }, index) => {
          if (forge && index === 0) {
            forges -= 1;
            const height = 6.1;
            homes.push({ ...front(level, wall, along, { width, height, manner: 'forge' }), room: roomFor({ height }, 'forge') });
          } else wanted.push(front(level, wall, along, { width, height: r(top ? HOME.top : HOME.height), ...(top ? { rock: { wide: width / 2 + 0.3, deep: 8, over: 3 } } : {}) }));
        });
      }
    }
  }
  // A town with fewer people leaves wall uncut, from the top down and the far ends inward.
  const order = wanted.map((home) => ({ home, rank: home.level * 10 + Math.abs(home.along) * 0.12 + roll() * 4 })).sort((x, y) => x.rank - y.rank);
  homes.push(...order.slice(0, programme.homes).map(({ home }) => home));
  // What nobody lives in is worked all the same: buttresses divide the bare stretches.
  for (const level of levels) for (const wall of level.walls) {
    if (wall.sheer) continue;
    const taken = [...homes.filter((home) => home.level === level.index && home.wall === wall.index).map(({ along, width }) => [along - width / 2 - 0.3, along + width / 2 + 0.3]),
      ...flights.filter((flight) => flight.wall === wall).map(({ span }) => span)];
    for (const [from, to] of openStretches(wall.length, taken, 0.8)) {
      const count = Math.floor((to - from - BUTTRESS.room) / BUTTRESS.pitch) + 1;
      if (to - from >= BUTTRESS.room) for (let index = 0; index < count; index += 1) buttresses.push({ wall, y: level.y, along: from + (to - from) * (index + 0.5) / count, width: BUTTRESS.width, top: level.index === levels.length - 1 });
    }
  }

  const [entry, last] = [levels[0].walls[ENTRY], levels[0].walls[END]];
  const hall = { ...front(levels[0], last, 0, { width: Math.min(17, last.length - 1.2), height: 17, manner: 'great', great: true }), rock: { wide: last.length / 2, deep: 6, over: 6 } };
  hall.room = { ...roomFor(hall, 'council'), rise: (levels.length - 1) * RISE + BROW - WELL_HEAD };
  const gate = { ...front(levels[0], entry, 0, { width: Math.min(12, entry.length - 1), height: 11, manner: 'gate', great: true }), rock: { wide: entry.length / 2, deep: 6, over: 4 } };
  gate.room = roomFor(gate, 'gate');
  // On every floor one home stands open: the one nearest the council hall.
  for (const level of levels) {
    const [open] = homes.filter((home) => home.level === level.index && !home.manner).toSorted((x, y) => Math.hypot(x.at.x - hall.at.x, x.at.z - hall.at.z) - Math.hypot(y.at.x - hall.at.x, y.at.z - hall.at.z));
    if (open) open.room = roomFor(open);
  }
  homes.push(hall, gate);
  return { shape: shape.name, walls, levels, flights, crossing, buttresses, homes, hall, gate, end, rim: (levels.length - 1) * RISE + BROW, ways: waysOf({ levels, flights, crossing, homes, hall, gate }) };
}

/**
 * What has to stay open for the whole hold to be walked: the avenue from the gate to the hall, the street past the
 * doors of every floor, the step from it to each door, and the foot and head of every flight. Those marked `walk` are
 * level ground from end to end, and the people of the hold go along them (holdWalks).
 */
function waysOf({ levels, flights, crossing, homes, hall, gate }) {
  const way = (from, to, width, walk = false) => ({ from, to, width, walk }), ways = [way(gate.at, hall.at, AVENUE, true)];
  const streetOut = (level) => (level ? STREET.terrace : STREET.floor);
  for (const { index, y, walls } of levels) {
    const out = streetOut(index);
    for (const wall of walls) {
      // Streets keep the same distance from neighbouring walls, so they meet at the corners.
      const reach = wall.length / 2 - (wall.sheer ? 0 : out * 0.42);
      if (!(index && wall.sheer)) ways.push(way(onWall(wall, -reach, -out, y), onWall(wall, reach, -out, y), STREET.width, true));
    }
  }
  for (const { level, wall, along, at, manner } of homes) {
    if (manner === 'great' || manner === 'gate') continue;
    ways.push(way(at, onWall(levels[level].walls[wall], along, -streetOut(level), at.y), manner ? PATH * 1.6 : PATH, true));
  }
  for (const { level, wall, foot, head, flip, y } of flights) {
    ways.push(way(onWall(wall, foot - flip * 0.9, -FLIGHT.out, y), onWall(wall, foot - flip * 0.9, -streetOut(level), y), FLIGHT.width));
    ways.push(way(onWall(wall, foot - flip * 0.9, -FLIGHT.out, y), onWall(wall, head + flip * FLIGHT.landing, -FLIGHT.out, y), FLIGHT.width));
    ways.push(way(onWall(wall, head + flip * FLIGHT.landing / 2, -0.6, y + RISE), onWall(wall, head + flip * FLIGHT.landing / 2, TREAD - STREET.terrace, y + RISE), FLIGHT.width));
  }
  if (crossing) for (const side of ['from', 'to']) {
    const wall = levels[0].walls[side === 'from' ? LEFT : RIGHT], along = alongOf(wall, crossing[side]);
    ways.push(way(onWall(wall, along, 0, RISE), onWall(wall, along, TREAD - STREET.terrace, RISE), BRIDGE.width, true));
  }
  return ways;
}
