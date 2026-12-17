import { CavernFloor } from '../cavern/CavernFloor.js';
import { GOODS, LANDMARKS } from './holdGoods.js';
import { depthIn, onWall } from './holdGeometry.js';
import { TREAD } from './planHold.js';

/** A terrace's parapet takes this much of its edge, and a wall this much of any floor. */
const PARAPET = 0.75, WALL = 0.35;
/** Room a landmark takes, and how far from the avenue's middle things beside it stand. */
const LANDMARK = 2.15, BESIDE = 2.6;
/** Metres between the places a street offers, and how often each thing stands there. */
const PITCH = 3.4, TERRACE_PITCH = 3.2, ROWS = Object.freeze([0, 5.5, 10.5]);
const TERRACE_GOODS = Object.freeze([['garden', 0.42], ['bench', 0.6], ['stores', 0.74], ['pine', 0.84]]);
const STREET_GOODS = Object.freeze([['pine', 0.26], ['bench', 0.44], ['stores', 0.62], ['cart', 0.76], ['brazier', 1]]);

/** The floor of a hold, terrace by terrace, as something to ask for room. */
export function holdFloor({ levels, walls, ways }) {
  return new CavernFloor(levels, ways, ({ index, back }, x, z) => {
    const outside = WALL - depthIn(walls, back, x, z);
    return index ? Math.max(outside, depthIn(walls, back - TREAD, x, z) + PARAPET) : outside;
  });
}

const pick = (table, roll) => table.find(([, upTo]) => roll < upTo)?.[0];

/**
 * Stands what a hold has in its streets, each thing where the floor has room for it.
 * @returns {{ kind: string, at: object, yaw: number }[]} what was stood
 */
export function furnishHold(b, plan, floor, look) {
  const { levels, hall, gate, end, programme } = plan, stood = [];
  const stand = (kind, spots, yaw) => {
    const { radius, block, draw } = GOODS[kind], at = floor.take(spots, radius);
    if (!at) return false;
    draw(b, at, yaw(at), look);
    stood.push({ kind, at, yaw: yaw(at) });
    if (block) b.nav.block(at, block, 2.6);
    return true;
  };
  const facing = (at) => Math.atan2(-at.x, 0.001), length = gate.at.z - hall.at.z;
  const beside = (radius, shares, sides = [-1, 1]) => shares.flatMap((share) => sides.map((side) => ({ x: side * (BESIDE + radius), y: 0, z: gate.at.z - length * share })));

  const landmark = floor.take(beside(LANDMARK, [0.5, 0.46, 0.54, 0.4, 0.6, 0.34, 0.66, 0.28, 0.72]), LANDMARK);
  if (landmark) {
    LANDMARKS[look.landmark](b, landmark, facing(landmark) + Math.PI / 2);
    b.nav.block(landmark, LANDMARK - 0.1, 4);
  }
  // Fires where the avenue leaves the gate and where it reaches the hall.
  for (const z of [gate.at.z - 5, hall.at.z + 5]) for (const side of [-1, 1]) stand('brazier', [0, 0.6, 1.2].map((out) => ({ x: side * (BESIDE + 0.95 + out), y: 0, z })), () => 0);
  for (let stall = 0; stall < programme.stalls; stall += 1) {
    const share = 0.2 + 0.6 * (stall + 0.5) / programme.stalls;
    stand('stall', beside(GOODS.stall.radius, [share, share + 0.04, share - 0.04, share + 0.08, share - 0.08], stall % 2 ? [1, -1] : [-1, 1]), (at) => facing(at) + Math.PI);
  }
  // Along the avenue, and in further rows where the cut is wide enough for them.
  for (let z = gate.at.z - 4; z > end + 4; z -= PITCH) for (const side of [-1, 1]) for (const row of ROWS) {
    const kind = pick(STREET_GOODS, b.random()), { radius } = GOODS[kind];
    if (b.random() < look.street * (row ? 0.6 : 1)) stand(kind, [0, 0.9, 1.8].map((out) => ({ x: side * (BESIDE + radius + row + out), y: 0, z: z + b.range(-0.6, 0.6) })), (at) => (GOODS[kind].long ? Math.PI / 2 : facing(at)));
  }

  for (const level of levels.slice(1)) {
    const top = level.index === levels.length - 1;
    for (const wall of levels[level.index - 1].walls) {
      if (wall.sheer) continue;
      const at = (along, radius) => onWall(wall, along, PARAPET + radius + 0.03, level.y), count = Math.floor(wall.length / TERRACE_PITCH);
      for (let place = 0; place < count; place += 1) {
        const along = -wall.length / 2 + (place + 0.5) * wall.length / count;
        const kind = top && place % 4 === 1 ? 'mirror' : pick(TERRACE_GOODS, b.random());
        if (!kind) continue;
        const { radius } = GOODS[kind];
        stand(kind, [0, 0.7, -0.7, 1.4, -1.4].map((shift) => at(along + shift, radius)), () => wall.yaw);
      }
    }
  }
  return stood;
}
