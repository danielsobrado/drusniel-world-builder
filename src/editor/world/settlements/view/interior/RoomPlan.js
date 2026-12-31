import { bedWing } from './RoomWing.js';
import { bindWorktops } from './Worktops.js';
import { hearthOrnament } from './HearthLayout.js';
import { OPENING } from './OpeningBake.js';
import { SIDE_PANE } from './WindowFrame.js';
import { furnishRoom, furnishingLights } from './RoomFurnishingPlan.js';

/**
 * What stands in a settlement's rooms, and what lights them.
 *
 * A plan is plain data in the room's own frame — x along the frontage, z
 * toward the door, heights above the floor — so the mesh builder draws it, the
 * collision provider blocks it and a test can read it, all from one list.
 * Rooms are dressed by the building's trade in the manner of a northern
 * fantasy hall: a stone hearth with its pot, furs and rugs, banners and a
 * shield or antlers on the wall, candles in sconces, casks and sacks.
 *
 * Deterministic: the same building is furnished the same on every visit.
 */

const FIRE = [1.0, 0.5, 0.18];
const CANDLE = [1.0, 0.72, 0.4];
/** An opening's daylight: a beam (`dir`, narrowing with `focus`) over a little soft `fill`. */
const DAYLIGHT = Object.freeze({ strength: 1.2, radius: 2.4, focus: 4, fill: 0.12 });
/**
 * A room this deep has a window in the middle of each side wall
 * (SettlementInteriorGeometry.sideWindow), its sill this far either side of the
 * middle: nothing hangs on the wall there. A banner is this wide either side of its hook.
 */
const WINDOW = Object.freeze({ depth: SIDE_PANE.roomDepth, half: 0.62 });
const BANNER_HALF = 0.42;
/** Where along a windowed side wall a banner hangs clear of the window, toward the back. */
const besideWindow = (middleZ) => middleZ - WINDOW.half - BANNER_HALF - 0.08;

/** Kinds that are stores rather than homes: stacked goods, no bed. */
const STORE_KINDS = new Set(['warehouse', 'barn']);
const TRADE_KINDS = new Set(['shop', 'bakery']);

/** A small seeded generator (mulberry32): the same house always gets the same room. */
export function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A piece that blocks: `solid` is `[x0, x1, z0, z1, height]`. */
const solid = (x0, x1, z0, z1, height) => [Math.min(x0, x1), Math.max(x0, x1), Math.min(z0, z1), Math.max(z0, z1), height];

function hearth(room, x, { trophy = false } = {}) {
  const ornament = hearthOrnament(room, x, trophy);
  // A candle in a bracket either side of the chimney breast, where the wall is long enough to carry them.
  const sconces = room.width >= 4.6
    ? [-1, 1].map((side) => ({ type: 'sconce', x: x + side * Math.min(1.9, room.width / 2 - 0.5), z: room.back + 0.05, y: 1.65, facing: [0, 1] }))
    : [];
  return [
    ...sconces,
    { type: 'hearth', x, z: room.back, solid: solid(x - 0.85, x + 0.85, room.back, room.back + 0.6, 1.6) },
    { type: 'pot', x, z: room.back + 0.34 },
    { type: 'bucket', x: x - 1.3, z: room.back + 0.3 },
    { type: 'firewood', x: x + 1.25, z: room.back + 0.3, solid: solid(x + 0.95, x + 1.55, room.back, room.back + 0.5, 0.5) },
    ...(ornament ? [ornament] : []),
  ];
}

function tableSet(x, z, width, depth, { benches = false } = {}) {
  const seats = benches
    ? [{ type: 'bench', x, z: z - depth / 2 - 0.35, length: width * 0.9 }, { type: 'bench', x, z: z + depth / 2 + 0.35, length: width * 0.9 }]
    : [{ type: 'stool', x: x - width / 4, z: z + depth / 2 + 0.3 }, { type: 'stool', x: x + width / 4, z: z - depth / 2 - 0.3 }];
  // One set: where the table cannot stand, nothing that goes with it does.
  const set = `table ${x} ${z}`;
  return [
    { type: 'table', x, z, width, depth, solid: solid(x - width / 2, x + width / 2, z - depth / 2, z + depth / 2, 0.8) },
    { type: 'candle', x: x + width * 0.2, z, y: 0.78 },
    { type: 'tableware', x: x - width * 0.18, z: z + depth * 0.12, y: 0.78 },
    ...seats,
  ].map((piece) => ({ ...piece, set }));
}

function goods(random, x, z, towardX, towardZ) {
  const pieces = [];
  const kinds = ['cask', 'sack', 'crate', 'cask', 'basket'];
  for (let index = 0; index < 3; index += 1) {
    const type = kinds[Math.floor(random() * kinds.length)];
    const px = x + towardX * index * 0.68;
    const pz = z + towardZ * (index % 2) * 0.62;
    pieces.push({ type, x: px, z: pz, solid: solid(px - 0.32, px + 0.32, pz - 0.32, pz + 0.32, type === 'basket' ? 0.4 : 0.8) });
  }
  return pieces;
}

function dwelling(room, random) {
  const { x0, x1, back, inner, width, depth, middleX, middleZ } = room;
  const pieces = [];
  if (width >= 3) pieces.push(...hearth(room, middleX));
  const bedSide = random() < 0.5 ? 1 : -1;
  // In a narrow room the hearth, its firewood and its bucket reach the back corners: the bed stands clear of them.
  const bedZ = back + (width >= 3 && width < 5.1 ? 1.05 : 0.2);
  if (depth >= bedZ - back + 2.8 && width >= 3.2) {
    const x = bedSide > 0 ? x0 + 0.06 : x1 - 1.06;
    pieces.push({ type: 'bed', x, z: bedZ, solid: solid(x, x + 1, bedZ, bedZ + 2, 0.6) });
    if (depth >= bedZ - back + 4) pieces.push({ type: 'chest', x: x + 0.5, z: bedZ + 2.55, solid: solid(x + 0.05, x + 0.95, bedZ + 2.25, bedZ + 2.85, 0.5) });
  }
  if (width >= 4.4 && depth >= 3.2) {
    // Across the room from the bed.
    const x = middleX + bedSide * width * 0.27;
    pieces.push(...tableSet(x, Math.min(middleZ + 0.2, inner - 1.9), 1.4, 0.8));
  }
  if (width >= 3.6 && depth >= 3.4) pieces.push({ type: 'rug', x: middleX, z: middleZ + 0.3, width: Math.min(2.4, width - 1.8), depth: Math.min(1.6, depth - 2.2), fur: random() < 0.5 });
  if (depth >= 3.6) {
    const wallX = bedSide > 0 ? x1 : x0;
    pieces.push({ type: 'banner', x: wallX - bedSide * 0.03, z: Math.min(back + depth * 0.3, besideWindow(middleZ)), y: 1.15, facing: [-bedSide, 0], hue: Math.floor(random() * 3) });
    pieces.push(...goods(random, wallX - bedSide * 0.45, inner - 0.5, -bedSide, -1));
  }
  return pieces;
}

function tavern(room, random) {
  const { x0, x1, back, inner, width, depth, middleX, middleZ } = room;
  const pieces = [];
  if (width >= 3) pieces.push(...hearth(room, middleX, { trophy: true }));
  if (width >= 4 && depth >= 3.4) {
    pieces.push({ type: 'counter', x: x0 + 0.95, z0: back + 1.3, z1: inner - 0.9, solid: solid(x0 + 0.7, x0 + 1.2, back + 1.3, inner - 0.9, 1.1) });
    for (let z = back + 1.6; z < inner - 1.1; z += 0.72) pieces.push({ type: 'cask', x: x0 + 0.34, z, solid: solid(x0 + 0.04, x0 + 0.64, z - 0.3, z + 0.3, 0.8) });
  }
  for (let x = x0 + 2.9; x < x1 - 1; x += 2.5) pieces.push(...tableSet(x, middleZ + 0.2, 1.7, 0.75, { benches: true }));
  // Only where it clears a head.
  if (width >= 4.5 && depth >= 4 && room.ceiling >= 2.85) pieces.push({ type: 'chandelier', x: middleX + 0.6, z: middleZ + 0.2 });
  // A common room is lit along its wall whether or not a wheel of candles fits under its joists:
  // a candle either side of the window, and the banner behind the one toward the back.
  const windowed = depth >= WINDOW.depth;
  const hue = Math.floor(random() * 3);
  if (depth >= 3.6) {
    for (const side of [-1, 1]) pieces.push({ type: 'sconce', x: x1 - 0.05, z: middleZ + side * (WINDOW.half + 0.2), y: 1.65, facing: [-1, 0] });
  }
  const bannerZ = windowed ? middleZ - WINDOW.half - 0.2 - BANNER_HALF - 0.12 : middleZ;
  if (bannerZ - BANNER_HALF >= back + 0.05) pieces.push({ type: 'banner', x: x1 - 0.03, z: bannerZ, y: 1.15, facing: [-1, 0], hue });
  return pieces;
}

function trade(room, random, kind) {
  const { x0, x1, back, inner, width, depth, middleX, middleZ } = room;
  const pieces = [];
  if (kind === 'bakery' && width >= 3) pieces.push(...hearth(room, middleX));
  if (depth >= 2.8) pieces.push({ type: 'shelves', x: x0, facing: 1, z0: back + 0.35, z1: inner - 0.7, solid: solid(x0, x0 + 0.36, back + 0.35, inner - 0.7, 1.7) });
  if (depth >= 2.8 && width >= 4) pieces.push({ type: 'shelves', x: x1, facing: -1, z0: back + 0.35, z1: inner - 0.7, solid: solid(x1 - 0.36, x1, back + 0.35, inner - 0.7, 1.7) });
  if (width >= 3.6 && depth >= 3.8) {
    pieces.push({ type: 'counter', x: middleX, crosswise: true, x0: middleX - 1.1, x1: middleX + 1.1, z: middleZ - 0.2, solid: solid(middleX - 1.1, middleX + 1.1, middleZ - 0.45, middleZ + 0.05, 1.05) });
    pieces.push({ type: 'candle', x: middleX + 0.7, z: middleZ - 0.2, y: 1.06 }, { type: 'tableware', x: middleX - 0.4, z: middleZ - 0.2, y: 1.06 });
  }
  if (kind !== 'bakery') pieces.push(...goods(random, middleX - 0.7, back + 0.45, 1, 1));
  return pieces;
}

function store(room, random, kind) {
  const { x0, x1, back, inner, width, depth, middleX } = room;
  const pieces = [];
  if (kind === 'smithy' && width >= 3) {
    pieces.push(...hearth(room, middleX).filter(({ type }) => type !== 'pot' && type !== 'shield' && type !== 'sconce'));
    pieces.push({ type: 'anvil', x: middleX, z: back + 1.5, solid: solid(middleX - 0.3, middleX + 0.3, back + 1.3, back + 1.7, 0.7) });
  }
  // The shelves first: goods are stacked round them, not through them.
  if (depth >= 3) pieces.push({ type: 'shelves', x: x1, facing: -1, z0: inner - 2.4, z1: inner - 0.7, solid: solid(x1 - 0.36, x1, inner - 2.4, inner - 0.7, 1.7) });
  for (let z = back + 0.45; z < inner - 1.2; z += 1.5) {
    pieces.push(...goods(random, x0 + 0.45, z, 1, 0), ...(width >= 4.5 ? goods(random, x1 - 0.45, z, -1, 0) : []));
  }
  return pieces;
}

function chapel(room) {
  const { back, inner, width, middleX } = room;
  const pieces = [
    { type: 'altar', x: middleX, z: back + 0.6, solid: solid(middleX - 0.7, middleX + 0.7, back + 0.3, back + 0.9, 1.05) },
    { type: 'candle', x: middleX - 0.45, z: back + 0.6, y: 1.06 },
    { type: 'candle', x: middleX + 0.45, z: back + 0.6, y: 1.06 },
    { type: 'banner', x: middleX - 1.3, z: back + 0.03, y: 1.2, facing: [0, 1], hue: 1 },
    { type: 'banner', x: middleX + 1.3, z: back + 0.03, y: 1.2, facing: [0, 1], hue: 1 },
    { type: 'rug', x: middleX, z: (back + inner) / 2 + 0.3, width: 0.9, depth: Math.max(1, inner - back - 2.6), fur: false },
  ];
  const half = (width - 1.5) / 2;
  if (half >= 0.8) {
    for (let z = back + 2.1; z < inner - 1.3; z += 1.15) {
      for (const side of [-1, 1]) {
        const x = middleX + side * (0.6 + half / 2);
        pieces.push({ type: 'bench', x, z, length: half * 0.9, back: true, solid: solid(x - half * 0.45, x + half * 0.45, z - 0.2, z + 0.2, 0.5) });
      }
    }
  }
  return pieces;
}

export const CHANDELIER_DROP = 0.95;
const WHEEL_RADIUS = 0.46;
const SPOKES = 4;
const WICK_HEIGHT = 0.2;

export function chandelierWicks({ x, z }, ceiling) {
  return Array.from({ length: SPOKES }, (_, i) => {
    const angle = Math.PI * (2 * i + 1) / SPOKES;
    return [x + Math.cos(angle) * WHEEL_RADIUS, ceiling - CHANDELIER_DROP + WICK_HEIGHT, z + Math.sin(angle) * WHEEL_RADIUS];
  });
}

/** Nearby rooms split fixture energy between the actual wicks before shadow and range tests. */
export function resolveEmitters(lights) {
  return lights.flatMap(light => light.wicks?.length
    ? light.wicks.map(at => ({ ...light, at, strength: light.strength / light.wicks.length })) : light);
}

/** How much more a candle gives where no hearth burns. */
const LONE_CANDLE = 4.5;

/** Fire, candles and daylight a room is lit by, from what stands in it and where its openings are. */
export function lightsOf(room, pieces, ceiling) {
  // Daylight falls in through each opening, into the room and down onto the floor in front of it.
  const lights = [{ sky: true, opening: OPENING.door, at: [(room.doorLeft + room.doorRight) / 2, 1.5, room.inner - 0.1], dir: [0, -0.5, -0.87], ...DAYLIGHT, strength: 1.5 }];
  if (room.depth >= WINDOW.depth) {
    lights.push({ sky: true, opening: OPENING.left, at: [room.x0 + 0.1, 1.6, room.middleZ], dir: [0.8, -0.6, 0], ...DAYLIGHT });
    lights.push({ sky: true, opening: OPENING.right, at: [room.x1 - 0.1, 1.6, room.middleZ], dir: [-0.8, -0.6, 0], ...DAYLIGHT });
  }
  // A room with no fire is lit by its candle alone, which has to reach its walls: a shop stood dark behind glowing panes.
  const alone = pieces.some(({ type }) => type === 'hearth') ? 1 : LONE_CANDLE;
  for (const piece of pieces) {
    if (piece.type === 'hearth') {
      // The fire is the room's brightest thing: hot inside the firebox, and a wide warm pool across the floor before it.
      lights.push({ at: [piece.x, 0.35, piece.z + 0.3], color: FIRE, hearth: true, strength: 3, radius: 0.45 });
      lights.push({ at: [piece.x, 0.55, piece.z + 0.85], color: FIRE, hearth: true, strength: 3.6, radius: 1.8 });
    }
    if (piece.type === 'sconce') lights.push({ at: [piece.x + piece.facing[0] * 0.3, piece.y + 0.25, piece.z + piece.facing[1] * 0.3], color: CANDLE, strength: 0.6, radius: 0.9 });
    if (piece.type === 'candle') lights.push({ at: [piece.x, piece.y + 0.3, piece.z], color: CANDLE, strength: 0.6 * alone, radius: 0.8 * Math.sqrt(alone) });
    lights.push(...furnishingLights(piece, FIRE));
    if (piece.type === 'chandelier') lights.push({ at: [piece.x, ceiling - 0.9, piece.z], wicks: chandelierWicks(piece, ceiling), color: CANDLE, strength: 1.3, radius: 1.5 });
  }
  return lights;
}

/** A small thing on the floor that does not block, by its half-width: it still needs its own patch of floor. */
const LOOSE = Object.freeze({ bucket: 0.15, stool: 0.19 });

/** What a piece covers of the floor, `[x0, x1, z0, z1]`, or null when it stands on, hangs from or lies under something. */
export function floorFootprint(piece) {
  if (piece.solid) return piece.solid;
  const half = LOOSE[piece.type];
  if (half) return [piece.x - half, piece.x + half, piece.z - half, piece.z + half];
  if (piece.type === 'bench') return [piece.x - piece.length / 2, piece.x + piece.length / 2, piece.z - 0.16, piece.z + 0.16];
  return null;
}

/**
 * Nothing stands in anything else: a piece whose floor overlaps one already
 * kept, or that does not `fits` the room, is left out. Blocking
 * pieces are kept first, in the order the room listed them, then the small
 * loose things where there is still floor for them; a table set goes together.
 */
export function withoutOverlaps(all, fits) {
  const kept = [];
  const dropped = new Set();
  const droppedSets = new Set();
  const free = (box) => kept.every((other) => Math.min(box[1], other[1]) - Math.max(box[0], other[0]) <= 0.02
    || Math.min(box[3], other[3]) - Math.max(box[2], other[2]) <= 0.02);
  for (const loose of [false, true]) {
    for (const piece of all) {
      const box = floorFootprint(piece);
      if (!box || Boolean(piece.solid) === loose || droppedSets.has(piece.set)) continue;
      if (fits(box) && free(box)) { kept.push(box); continue; }
      dropped.add(piece);
      if (piece.solid && piece.set) droppedSets.add(piece.set);
    }
  }
  return all.filter((piece) => !dropped.has(piece) && !droppedSets.has(piece.set));
}

/**
 * @param {object} building a planned building with its `kind`
 * @param {{ x0: number, x1: number, back: number, inner: number, doorLeft: number, doorRight: number }} shell
 *   its room (SettlementInteriorGeometry.houseShell)
 * @param {number} ceiling the room's height, in metres
 * @returns {{ pieces: object[], lights: object[], windows: boolean }} heights are above the floor
 */
export function planRoom(building, shell, ceiling = 2.7, tops = null) {
  const room = {
    ...shell,
    ceiling,
    width: shell.x1 - shell.x0,
    depth: shell.inner - shell.back,
    middleX: (shell.x0 + shell.x1) / 2,
    middleZ: (shell.back + shell.inner) / 2,
  };
  const random = seeded(Math.round(building.x * 131 + building.z * 71) ^ 0x51ed27);
  const { kind } = building;
  const own = kind === 'chapel' ? chapel(room)
    : kind === 'tavern' ? tavern(room, random)
      : TRADE_KINDS.has(kind) ? trade(room, random, kind)
        : STORE_KINDS.has(kind) || kind === 'smithy' ? store(room, random, kind)
          : dwelling(room, random);
  const all = furnishRoom(room, building, own);
  if (tops) bindWorktops(all, tops);
  // The way in stays clear: nothing on the floor in the strip just inside the door, and nothing outside the room.
  const clear = [room.doorLeft - 0.35, room.doorRight + 0.35, room.inner - 1.5, room.inner];
  const pieces = withoutOverlaps(all, (box) => {
    if (box[0] < room.x0 - 0.01 || box[1] > room.x1 + 0.01 || box[2] < room.back - 0.01 || box[3] > room.inner + 0.01) return false;
    return box[1] <= clear[0] || box[0] >= clear[1] || box[3] <= clear[2];
  });
  const plan = { pieces, lights: lightsOf(room, pieces, ceiling), windows: room.depth >= WINDOW.depth };
  const wing = bedWing(room, pieces, floorFootprint);
  if (wing) plan.wing = wing;
  return plan;
}
