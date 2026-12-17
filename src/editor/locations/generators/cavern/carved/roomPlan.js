/**
 * The rooms a home can have behind an open door, as measurements: what is drawn (homeRoom) and where one may walk
 * (closeRound) are both worked out from them. Nothing here draws.
 */

/** A vault, as shares of a room's height and half its width: where its walls end, its shoulder, and the width of its flat. */
export const VAULT = Object.freeze({ wall: 0.75, shoulder: 0.95, flat: 0.62 });
/** Rock left between a room's vault and the top of its house. */
const ROOF = 0.9;
/** How near a wall, and how near the sides of the door, a walker's middle may come. */
const WALL = 0.3, JAMB = 0.22;

/** Columns down both sides of a great hall, as `[from, to]` in from its back wall. */
const COLONNADE = [2.6, 7.4, 12.2, 17].flatMap((from) => [-1, 1].map((side) => ({ kind: 'column', along: [side * 4.1 - 0.75, side * 4.1 + 0.75], in: [from, from + 1.5] })));

/**
 * Metres: half the width, the depth and the height; whether the door's leaf stands open in it and a lamp hangs in it;
 * `wells`, open to the sky over `[from, to]` of its depth; and the furniture, as `[from, to]` along the room and in from
 * its back wall. Every piece stands clear of the way in.
 */
const ROOMS = Object.freeze({
  home: {
    half: 2.3, deep: 5.5, height: 3.6, leaf: true, lamp: true, wells: [],
    furniture: [
      { kind: 'bed', along: [-2.35, -1.2], in: [-0.1, 2.15], top: 0.46 },
      { kind: 'table', along: [0.85, 2.35], in: [-0.1, 0.7], top: 0.82 },
      { kind: 'bench', along: [1.8, 2.35], in: [1.5, 3.1], top: 0.44 },
      { kind: 'jars', along: [-2.1, -1.5], in: [2.9, 4], top: 0 },
    ],
  },
  forge: {
    half: 3, deep: 6.4, height: 4.4, leaf: false, lamp: true, wells: [],
    furniture: [
      { kind: 'hearth', along: [-2.1, 0.5], in: [-0.1, 1.5], top: 0.92 },
      { kind: 'anvil', along: [0.75, 1.65], in: [2.5, 3.3], top: 0.6 },
      { kind: 'trough', along: [-2.95, -2], in: [2.4, 3.7], top: 0.68 },
      { kind: 'rack', along: [2.45, 3.05], in: [0.2, 2.2], top: 1.9 },
    ],
  },
  council: {
    half: 6.4, deep: 21, height: 9.6, leaf: false, lamp: false, wells: [[3.2, 6.2], [9, 12], [14.8, 17.8]],
    furniture: [
      ...COLONNADE,
      { kind: 'seat', along: [-1.6, 1.6], in: [-0.1, 2.4], top: 0.5 },
      { kind: 'board', along: [-1.1, 1.1], in: [6.4, 13.4], top: 0.86 },
    ],
  },
  gate: {
    half: 3.5, deep: 9.5, height: 5.6, leaf: false, lamp: true, wells: [],
    furniture: [
      { kind: 'doors', along: [-2.5, 2.5], in: [-0.1, 0.5], top: 4.2 },
      { kind: 'bench', along: [-3.55, -2.95], in: [3, 6], top: 0.44 },
      { kind: 'bench', along: [2.95, 3.55], in: [3, 6], top: 0.44 },
    ],
  },
});

/** The room of a house `height` metres tall. */
export function roomFor({ height }, kind = 'home') {
  const room = ROOMS[kind];
  return { kind, ...room, height: Math.min(room.height, height - ROOF) };
}

/** The room's cross-section: a floor, upright walls and a low vault, counter-clockwise from its left foot. */
export function profileOf({ half, height }) {
  const side = [[half, 0], [half, height * VAULT.wall], [half * VAULT.flat, height * VAULT.shoulder]];
  return [[-half, 0], [0, 0], ...side, [0, height], ...side.map(([u, v]) => [-u, v]).reverse().slice(0, -1)];
}

/** Closes a home's rock to walkers but for its door and the floor of its room; `close(u, d)` takes two ranges on its plan. */
export function closeRound({ half, deep, furniture }, { door, depth, reach, near, far }, close) {
  const gap = door / 2 - JAMB, inner = half - WALL, back = depth + deep, end = Math.max(far, back + WALL), wide = Math.max(reach, half + WALL);
  for (const side of [-1, 1]) {
    const beside = (from) => [side * from, side * wide].sort((a, b) => a - b);
    close(beside(gap), [near, depth + WALL]);
    close(beside(inner), [depth, end]);
  }
  close([-wide, wide], [back - WALL, end]);
  for (const { along: [from, to], in: [first, last] } of furniture) close([from - WALL, to + WALL], [back - last - WALL, back - first + WALL]);
}
