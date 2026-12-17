import { grownBayOpenings } from './grownOpenings.js';

/**
 * A family's home grown round one living tree: a stair winds up from the street to a railed deck, and the
 * trunk rises through the round room on it into the crown. Metres, in the workshop's frame: y up from the
 * pad, front toward +z, and angles from the front toward +x.
 */
export const CANOPY_HOME = Object.freeze({
  footprint: Object.freeze([13.4, 13.4]),
  /** To the top of the crown. */
  height: 18.5,
  /** Trunk radius by height; the room and the deck are fastened to it. */
  trunk: Object.freeze([[-0.9, 2.3], [0, 1.85], [1.3, 1.4], [3, 1.22], [4.6, 1.12], [7, 1], [9, 0.95], [10.2, 0.6]]),
  deck: Object.freeze({ y: 4.4, radius: 4.75, thickness: 0.14 }),
  room: Object.freeze({ radius: 3.4, wall: 2.45, bays: 14, thickness: 0.2, rib: 0.115 }),
  roof: Object.freeze({ eaveRadius: 4.35, eaveY: 6.6, topRadius: 1, topY: 9.5 }),
  crown: Object.freeze({ y: 14.2, radius: 6.4, rise: 4.1 }),
  stair: Object.freeze({ radius: 5.45, width: 1.35, foot: 1.12, top: -0.18, steps: 22 }),
  /** Where the stair ends beside the deck, on past its last step. */
  landing: Object.freeze({ to: -0.5 }),
  rail: 1,
  /** Foot of the stair, seen from the side one walks up to it. */
  entrance: Object.freeze({ x: 5.35, z: 2.2, width: 1.3, height: 2.2 }),
});

const { deck, room, stair, landing, trunk, rail } = CANOPY_HOME;
const BAY = Math.PI * 2 / room.bays;

/** Where the room's door and windows are asked for, by bay: the door faces the landing. */
const ASKED = Object.freeze({ 0: 'door', 2: 'window', 4: 'window', 7: 'window', 9: 'window', 12: 'window' });
const OPENINGS = grownBayOpenings(room, ASKED);
/** What fills each bay of the room's wall, by the bay's middle angle. */
export const HOME_BAYS = Object.freeze(Array.from({ length: room.bays }, (_, index) => Object.freeze({
  angle: index * BAY + (stair.top + landing.to) / 2,
  opening: OPENINGS[index],
})));
export const HOME_BAY_ANGLE = BAY;

/** The middle of one step of the stair: its angle, and the height of its tread. */
export function homeStep(index) {
  const share = (index + 0.5) / stair.steps;
  return { angle: stair.foot + (stair.top - stair.foot) * share, y: deck.y * (index + 1) / stair.steps };
}

/** Whether the deck's edge is open at an angle: where the landing joins it. */
export const openToLanding = (angle) => {
  const turned = Math.atan2(Math.sin(angle), Math.cos(angle));
  return turned < stair.top && turned > landing.to;
};

/** A box on a circle round the trunk, its width along the circle. */
const onCircle = (angle, radius, box) => ({ x: Math.sin(angle) * radius, z: Math.cos(angle) * radius, yaw: angle, ...box });

/** Boxes side by side round an arc, each as wide as its share of it. */
function arc(from, to, radius, pieces, box, keep = () => true) {
  const step = (to - from) / pieces;
  return Array.from({ length: pieces }, (_, index) => from + step * (index + 0.5)).filter(keep)
    .map((angle) => onCircle(angle, radius, { width: Math.abs(step) * radius + 0.05, ...box }));
}

/** Drawn steps to one solid tread: a walker only stands on a box wider than himself. */
const STEPS_PER_TREAD = 2;
const DECK_STRIPS = 9;
const TRUNK_HEIGHT = 12;

export function canopyHomeSolids() {
  const solids = [
    // The trunk, its root flare and, in the room, what is left of it.
    { x: 0, z: 0, y: 0, width: trunk[2][1] * 1.75, depth: trunk[2][1] * 1.75, height: TRUNK_HEIGHT },
    { x: 0, z: 0, y: 0, width: trunk[2][1] * 1.75, depth: trunk[2][1] * 1.75, height: TRUNK_HEIGHT, yaw: Math.PI / 4 },
  ];
  // The deck, as strips across its circle.
  const strip = deck.radius * 2 / DECK_STRIPS;
  for (let index = 0; index < DECK_STRIPS; index += 1) {
    const z = -deck.radius + strip * (index + 0.5);
    solids.push({ x: 0, z, y: deck.y - deck.thickness, width: Math.sqrt(deck.radius ** 2 - z * z) * 2, depth: strip + 0.02, height: deck.thickness, walkable: true });
  }
  const bayWidth = BAY * room.radius;
  for (const { angle, opening } of HOME_BAYS) {
    if (opening !== 'door') solids.push(onCircle(angle, room.radius, { y: deck.y, width: bayWidth + 0.1, depth: room.thickness, height: room.wall }));
  }
  const [inner, outer] = [stair.radius - stair.width / 2, stair.radius + stair.width / 2];
  for (let index = 0; index < stair.steps; index += STEPS_PER_TREAD) {
    const [first, second] = [homeStep(index), homeStep(index + STEPS_PER_TREAD - 1)];
    const angle = (first.angle + second.angle) / 2, run = Math.abs(stair.top - stair.foot) / stair.steps * STEPS_PER_TREAD;
    solids.push(onCircle(angle, stair.radius, { y: second.y - 0.3, width: run * outer + 0.06, depth: stair.width, height: 0.3, walkable: true }));
    for (const radius of [inner, outer]) solids.push(onCircle(angle, radius, { y: second.y, width: run * radius + 0.06, depth: 0.1, height: rail }));
  }
  // The landing reaches in over the deck's rim, so there is no gap to fall through.
  const ledge = outer - deck.radius + 0.5;
  solids.push(...arc(landing.to, stair.top, outer - ledge / 2, 2, { y: deck.y - deck.thickness, depth: ledge, height: deck.thickness, walkable: true }));
  solids.push(...arc(landing.to, stair.top, outer, 2, { y: deck.y, depth: 0.1, height: rail }));
  solids.push(onCircle(landing.to, (deck.radius + outer) / 2, { y: deck.y, width: 0.1, depth: outer - deck.radius, height: rail }));
  solids.push(...arc(stair.top, stair.top + Math.PI * 2, deck.radius - 0.08, 28, { y: deck.y, depth: 0.1, height: rail }, (angle) => !openToLanding(angle)));
  for (const { x, z, yaw, size: [width, height, depth] } of HOME_FURNITURE) solids.push({ x, z, yaw, y: deck.y, width, depth, height });
  return solids;
}

const inRoom = (kind, angle, radius, size) => Object.freeze({ kind, x: Math.sin(angle) * radius, z: Math.cos(angle) * radius, yaw: angle, size });
/** What stands in the room, against its wall: kind, angle, distance from the trunk, and size [width, height, depth]. */
export const HOME_FURNITURE = Object.freeze([
  inRoom('bed', 2.35, 2.72, [1.9, 0.55, 0.85]),
  inRoom('chest', 3.35, 2.85, [0.9, 0.5, 0.5]),
  inRoom('table', 4.55, 2.6, [1.1, 0.74, 0.6]),
]);
