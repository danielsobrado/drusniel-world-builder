import { OPENING_RULES } from '../../../architecture/OpeningRules.generated.js';
import { createRandom } from '../../../workshop/ProceduralRandom.js';
import { hashInts } from '../hashInts.js';
import { COURSE, flatHost, roundHost, standingWall } from './ruinWall.js';

/**
 * What the drow built above ground and left when they went below: each piece as its walls, its loose blocks and
 * what else stands in it. A piece has a few variants, by seed. Metres, in the workshop's frame.
 */

const courses = (metres) => Math.round(metres / COURSE) * COURSE;
/** Loose blocks from this size up are in a walker's way. */
export const SOLID_BLOCK = 0.62;

/**
 * Blocks lying where a wall fell, kept out of the way of every door.
 * @param {{ x: number, z: number, reach: number, count: number }[]} heaps
 * @param {number[]} footprint the plot it all has to lie in
 * @param {{ x: number, z: number, yaw: number, width: number }[]} doors
 */
function rubble(random, heaps, [wide, deep], doors = []) {
  return heaps.flatMap(({ x, z, reach, count }) => Array.from({ length: count }, () => {
    const angle = random() * Math.PI * 2, out = Math.sqrt(random()) * reach;
    return { x: x + Math.sin(angle) * out, z: z + Math.cos(angle) * out, size: 0.3 + random() ** 2 * 0.75, yaw: random() * Math.PI, lean: (random() - 0.5) * 0.5 };
  })).filter(({ x, z, size }) => Math.abs(x) + size / 2 < wide / 2 && Math.abs(z) + size / 2 < deep / 2).filter((block) => doors.every((door) => {
    const dx = block.x - door.x, dz = block.z - door.z, sin = Math.sin(door.yaw), cos = Math.cos(door.yaw);
    return Math.abs(dx * cos - dz * sin) > door.width / 2 + block.size || Math.abs(dx * sin + dz * cos) > OPENING_RULES.door.ahead + block.size + 0.8;
  }));
}

/** Where a wall's open doors stand, on plan. */
const doorsOf = ({ host, openings }) => openings.filter(({ kind, shut }) => kind === 'door' && !shut)
  .map(({ u, width }) => { const [x, , z] = host.at(u, 0, 0); return { x, z, yaw: host.yaw(u), width }; });

const slit = (u, v) => ({ kind: 'window', u, v, width: 0.42, height: 1.5, rim: 0.26 });

// A round wall's doorway narrows inward with its radius, so a tower's doors are wider than a hall would need.
/** The watchtower that is still kept: whole to its battlements, a guardroom below and a fire on its deck. */
function watchTower(variant) {
  const radius = 3.1, battlement = courses(9.7), length = Math.PI * 2 * radius, seed = hashInts(0x7a7c, variant);
  const wall = standingWall({
    host: roundHost(radius, 0.035), length, closed: true, thickness: 0.8, seed,
    built: () => battlement,
    asks: [{ kind: 'door', u: 0, v: 0, width: 1.3, height: 2.4, rim: 0.26 }, ...[-0.25, 0.25, 0.48].flatMap((turn) => [slit(length * turn, 4.2), slit(length * turn, 7.2)]), slit(0, 5.6)],
  });
  return { walls: [wall], blocks: [], columns: [], decks: [{ y: 3.35, radius: 2.2 }, { y: battlement - 0.6, radius: 2.1 }], merlons: { wall, y: battlement, count: 9, height: 1.05 }, fire: { x: 0, y: battlement - 0.6, z: 0 }, footprint: [8.4, 9.6], height: battlement + 1 };
}

/** A tower broken open on one side, its stones lying where they came down. */
function brokenTower(variant) {
  const seed = hashInts(0xb10c, variant), random = createRandom(seed), radius = 3.2, length = Math.PI * 2 * radius, side = variant % 2 ? -1 : 1;
  const breach = side * length * (0.27 + random() * 0.08), wall = standingWall({
    host: roundHost(radius, 0.03), length, closed: true, thickness: 0.85, seed, built: () => courses(7.6),
    breaches: [{ at: breach, width: length * 0.62, down: 0.95 }, { at: -breach * 0.7, width: length * 0.3, down: 0.35 }],
    asks: [{ kind: 'door', u: 0, v: 0, width: 1.3, height: 2.2, rim: 0.26 }, slit(-side * length * 0.22, 3.9), slit(-side * length * 0.36, 2.2)],
  });
  const footprint = [11.6, 9.6], angle = breach / radius, at = (out) => ({ x: Math.sin(angle) * out, z: Math.cos(angle) * out });
  return { walls: [wall], blocks: rubble(random, [{ ...at(4), reach: 1.9, count: 24 }, { ...at(1.2), reach: 1.3, count: 7 }], footprint, doorsOf(wall)), columns: [], decks: [], footprint, height: 7.6 };
}

/** A hall without its roof: one gable still up, columns down the middle, most of them fallen. */
function fallenHall(variant) {
  const seed = hashInts(0x4a11, variant), random = createRandom(seed), half = { x: 3.6, z: 5.8 }, thickness = 0.8, side = variant % 2 ? -1 : 1, eaves = courses(3.8);
  /** Broken off blunt, a little below its peak. */
  const gable = (u) => courses(eaves + Math.max(0, Math.min(0.74, 1 - Math.abs(u) / half.x)) * 3.6);
  const wallOf = (x, z, yaw, length, built, breaches, asks) => standingWall({ host: flatHost({ x, z }, yaw), length, built, thickness, breaches, asks, seed: hashInts(seed, Math.round(yaw * 100)) });
  const walls = [
    wallOf(0, half.z, 0, half.x * 2, () => eaves, [{ at: side * 2.8, width: 4.4, down: 0.85 }], [{ kind: 'door', u: 0, v: 0, width: 1.5, height: 2.5, rim: 0.26 }]),
    wallOf(0, -half.z, Math.PI, half.x * 2, gable, [], [{ kind: 'window', u: 0, v: 1.7, width: 1.1, height: 3, rim: 0.26 }]),
    wallOf(side * half.x, 0, side * Math.PI / 2, (half.z - thickness) * 2, () => eaves, [{ at: 1.5 * side, width: 8.6, down: 0.95 }], []),
    wallOf(-side * half.x, 0, -side * Math.PI / 2, (half.z - thickness) * 2, () => eaves, [{ at: 3.6 * side, width: 3.4, down: 0.6 }], [-2.6, 0].map((u) => ({ kind: 'window', u: u * side, v: 1.3, width: 0.6, height: 1.7, rim: 0.26 }))),
  ];
  const columns = [-1, 1].flatMap((across) => [-2.6, 1].map((z) => ({ x: across * 1.75, z, radius: 0.34, height: courses(random() < 0.35 ? 3.4 : 0.6 + random() * 1.4) })));
  const footprint = [11.6, 14.6];
  return { walls, columns, decks: [], footprint, height: eaves + 3.2,
    blocks: rubble(random, [{ x: side * (half.x + 0.9), z: -0.8, reach: 1.6, count: 20 }, { x: side * 1.6, z: -1, reach: 1.9, count: 10 }, { x: side * 3, z: half.z + 0.5, reach: 1.1, count: 7 }], footprint, doorsOf(walls[0])) };
}

/** The head of a great arch standing out of the ground that has risen round it. */
function buriedArch(variant) {
  const seed = hashInts(0xa4c4, variant), random = createRandom(seed), length = 7.6, side = variant % 2 ? -1 : 1;
  const wall = standingWall({
    host: flatHost({ x: 0, z: 0.7 }, 0), length, thickness: 1.4, seed, built: (u) => courses(4.9 - Math.max(0, Math.abs(u) - 2.2) * 1.5),
    breaches: [{ at: side * length * 0.5, width: 3, down: 0.6 }], asks: [{ kind: 'door', u: 0, v: 0, width: 3, height: 3.4, rim: 0.26 }],
  });
  const footprint = [10.4, 7.6];
  return { walls: [wall], columns: [], decks: [], footprint, height: 4.9, blocks: rubble(random, [{ x: side * 4, z: 0.4, reach: 1.4, count: 13 }, { x: -side * 3.6, z: -1.6, reach: 1, count: 5 }], footprint, doorsOf(wall)) };
}

/** The head of a stair that once led down, walled up when the last of them had gone. */
function sealedStair(variant) {
  const seed = hashInts(0x5ea1, variant), random = createRandom(seed), half = { x: 1.9, z: 2.7 }, thickness = 0.62, front = courses(3.4), back = courses(1.3);
  const slope = (along) => courses(back + (front - back) * Math.min(1, Math.max(0, along)));
  const walls = [
    standingWall({ host: flatHost({ x: 0, z: half.z }, 0), length: half.x * 2, built: () => front + COURSE, thickness, seed, asks: [{ kind: 'door', u: 0, v: 0, width: 1.4, height: 2.6, rim: 0.26, shut: true }] }),
    standingWall({ host: flatHost({ x: 0, z: -half.z }, Math.PI), length: half.x * 2, built: () => back, thickness, seed: seed + 1 }),
    ...[-1, 1].map((side) => standingWall({ host: flatHost({ x: side * half.x, z: 0 }, side * Math.PI / 2), length: (half.z - thickness) * 2, built: (u) => slope((half.z - u * side) / (half.z * 2)), thickness, seed: seed + 2 + side })),
  ];
  const footprint = [7.4, 8];
  return { walls, columns: [], decks: [], footprint, roof: { halfX: half.x - thickness, from: -half.z + thickness, to: half.z - thickness, slope: (z) => slope((z + half.z) / (half.z * 2)) },
    blocks: rubble(random, [{ x: 2.9, z: -1.6, reach: 1, count: 5 }, { x: -2.7, z: 1.9, reach: 0.8, count: 4 }], footprint), height: front };
}

const FORMS = Object.freeze({ watchTower, brokenTower, fallenHall, buriedArch, sealedStair });
export const RUIN_KINDS = Object.freeze(Object.keys(FORMS));
/** The one piece somebody still keeps. */
export const WATCHTOWER = 'watchTower';
export const RUIN_VARIANTS = 2;

const MADE = new Map();
/** The form of one variant of a piece. */
export function ruinForm(kind, variant) {
  const key = `${kind}|${variant % RUIN_VARIANTS}`;
  if (!MADE.has(key)) MADE.set(key, Object.freeze(FORMS[kind](variant % RUIN_VARIANTS)));
  return MADE.get(key);
}

/** The way in or through, in the mesh's frame: the first wall's door. */
export function ruinEntrance({ walls: [wall] }) {
  const { u, width, height } = wall.openings.find(({ kind }) => kind === 'door'), [x, , z] = wall.host.at(u, 0, 0);
  return { x, z, width, height };
}
