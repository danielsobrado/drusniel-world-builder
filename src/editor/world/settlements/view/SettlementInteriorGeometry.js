import { startCraftRoom } from '../../../craft/RoomCraft.js';
import { buildingEntry } from '../SettlementBuildingCatalog.js';
import { JOIST_DROP } from './interior/HearthLayout.js';
import { SIDE_PANE, roomWindowFrame } from './interior/WindowFrame.js';
import { lightRanges } from './interior/InteriorLightRanges.js';
import { worktopHeights } from './interior/Worktops.js';
import { InteriorBuilder } from './interior/InteriorBuilder.js';
import { drawPiece } from './interior/RoomFurnitureMesh.js';
import { plankFloor } from './interior/PlankFloor.js';
import { roomOcclusion } from './interior/RoomOcclusion.js';
import { RoomBounce } from './interior/RoomBounce.js';
import { NEUTRAL_MOOD, moodLights } from './interior/RoomMood.js';
import { RoomTracer } from './interior/RoomTracer.js';
import { shelfBlockers, wallShelves } from './interior/WallContacts.js';
import { fitWindowShelves } from './interior/RoomShelves.js';
import { RoomContacts } from './interior/RoomContacts.js';
import { RoomSurfaces } from './interior/RoomSurfaces.js';
import { roomShadow } from './interior/RoomShadow.js';
import { STANDARD_TOPS } from './interior/Worktops.js';
import { drawWing } from './interior/RoomWing.js';
import { planRoom, resolveEmitters } from './interior/RoomPlan.js';
import { wallStone } from './interior/CutStonework.js';
import { buildExteriorDoorway } from './interior/SettlementExteriorDoor.js';
import { drainJob } from '../SettlementArrayJobs.js';

/**
 * What is behind every open door of a settlement: a timber-framed room over a
 * stone base course, plank floor and beamed ceiling, its windows, its hearth
 * and furniture (RoomPlan), and the doorway itself — the dark opening, its
 * frame and the leaf standing open.
 *
 * The pooled house meshes are shells: their walls face outward only and there
 * is nothing inside them. A room is the clear floor measured behind each
 * house's door (SettlementDoors.generated), so it fits inside the shell rather
 * than through it. Rooms differ with every house, so they are not pooled; a
 * rooms are batched by material and spatial cell for conservative frustum culling.
 *
 * Pure geometry in settlement-local space: x is plan x, z is minus plan z, y is
 * absolute. No three.
 */

/** How a house is laid out for walking into; the collision provider builds its walls from the same numbers. */
export const HOUSE_SHELL = Object.freeze({
  /** A plot is its mesh plus a hand's breadth; the wall is inside it. */
  plotMargin: 0.5,
  floorOffset: 0.05,
  wallThickness: 0.55,
  /** Clear width left for the character either side of the door's own. */
  doorwayEase: 0.3,
  ceiling: 2.7,
  /** Kept between the room's ceiling and the lowest timber of the storey above. */
  ceilingClearance: 0.06,
});

/** Tints over the town's surface sets (wood, plaster, stone), and plain colours. */
const PLANKS = [0.46, 0.33, 0.22];
const BEAM = [0.3, 0.19, 0.12];
const DAUB = [0.64, 0.53, 0.38];
const BASE_STONE = [0.36, 0.34, 0.31];
const HEARTH_FLAGS = [0.3, 0.29, 0.27];
/** Leaded glass seen from the room. */
const GLASS = [0.4, 0.5, 0.46];
/** Metres by which each bar of a window laps the one it crosses. */
const BAR_LAP = 0.0015;
/** Height of the stone base course round the room, and spacing of posts and joists. */
const FRAME = Object.freeze({ base: 0.85, posts: 1.9, joists: 0.95 });

/**
 * One enterable house in its footprint's frame (x along the frontage, z toward
 * the front): the room's floor, and the doorway through its front wall. Null
 * for a building with no door to open or no room behind it.
 */
export function houseShell(building) {
  const { door } = building;
  if (!door?.room) return null;
  const [x0, x1, z0, z1] = door.room;
  const clear = Math.max(door.width, 0.9) + HOUSE_SHELL.doorwayEase;
  const doorLeft = Math.max(x0 + 0.1, door.x - clear / 2);
  const doorRight = Math.min(x1 - 0.1, door.x + clear / 2);
  if (doorRight - doorLeft < 0.9) return null;
  // The front wall runs from the room to the outermost stone of the façade.
  return { x0, x1, back: z0, inner: z1, front: Math.max(z1 + 0.2, door.face ?? door.z), doorLeft, doorRight };
}

/**
 * One wall of the room, from inside: a coursed stone base plinth, daub above,
 * 3D hand-hewn timber columns standing proud of it, and a rail/wall plate where
 * they meet. The wall runs from (ax, az) to (bx, bz); `facing` points into the room.
 */
function framedWall(b, ax, az, bx, bz, facing, floor, top, clear = null) {
  const base = floor + FRAME.base;
  b.use('stone').wall(ax, az, bx, bz, floor, base, facing, BASE_STONE, 0.5);
  b.use('plaster').wall(ax, az, bx, bz, base, top, facing, DAUB, 0.45);
  const length = Math.hypot(bx - ax, bz - az);
  if (length < 0.3) return;
  const [ux, uz] = [(bx - ax) / length, (bz - az) / length];
  const proud = 0.085;
  const beamBox = (from, to, bottom, upper, depth = proud, color = BEAM) => {
    const xA = ax + ux * from;
    const zA = az + uz * from;
    const xB = ax + ux * to;
    const zB = az + uz * to;
    const minX = Math.min(xA, xB, xA + facing[0] * depth, xB + facing[0] * depth);
    const maxX = Math.max(xA, xB, xA + facing[0] * depth, xB + facing[0] * depth);
    const minZ = Math.min(zA, zB, zA + facing[1] * depth, zB + facing[1] * depth);
    const maxZ = Math.max(zA, zB, zA + facing[1] * depth, zB + facing[1] * depth);
    b.box(minX, maxX, minZ, maxZ, bottom, upper, color, { underside: true, density: 0.9 });
  };
  // Irregular coursed stone relief blocks along the interior plinth base.
  b.use('stone');
  const onWall = (along, y, out) => [ax + ux * along + facing[0] * out, y, az + uz * along + facing[1] * out];
  const relief = (from, to, bottom, upper, depth, color) => wallStone(b, onWall, facing, [from, to], [bottom, upper], depth, color);
  let cursor = 0.04;
  let stoneIdx = 0;
  while (cursor < length - 0.18) {
    const stoneW = Math.min(length - cursor - 0.04, 0.34 + ((stoneIdx * 19) % 7) * 0.055);
    const split = stoneIdx % 3 === 1;
    if (split) {
      const midY = floor + (base - floor) * (0.46 + ((stoneIdx * 11) % 5) * 0.03);
      relief(cursor, cursor + stoneW - 0.025, floor + 0.01, midY - 0.012, 0.038, shade(BASE_STONE, 0.94 + (stoneIdx % 3) * 0.05));
      relief(cursor, cursor + stoneW - 0.025, midY + 0.012, base - 0.01, 0.034, shade(BASE_STONE, 1.04 - (stoneIdx % 2) * 0.06));
    } else {
      relief(cursor, cursor + stoneW - 0.025, floor + 0.01, base - 0.01, 0.036, shade(BASE_STONE, 0.96 + (stoneIdx % 3) * 0.04));
    }
    cursor += stoneW;
    stoneIdx += 1;
  }
  b.use('wood');
  beamBox(0, length, base - 0.07, base + 0.08, proud);
  beamBox(0, length, top - 0.18, top, proud * 1.12);
  const posts = Math.max(1, Math.round(length / FRAME.posts));
  // A knee brace from a post up to the wall plate, where the bay is wide enough to take one.
  const brace = (at, toward) => {
    const point = (along, y) => [ax + ux * along + facing[0] * proud, y, az + uz * along + facing[1] * proud];
    b.quad(point(at, top - 0.78), point(at, top - 0.62), point(at + toward * 0.6, top - 0.18), point(at + toward * 0.72, top - 0.18),
      [facing[0], 0, facing[1]], BEAM, 0.9);
  };
  for (let post = 0; post <= posts; post += 1) {
    const at = Math.min(length - 0.09, Math.max(0.09, length * post / posts));
    // No post stands inside the hearth built against this wall.
    if (clear && at > clear[0] && at < clear[1]) continue;
    // Full-height 3D timber column with flared foot collar.
    beamBox(at - 0.1, at + 0.1, floor, floor + 0.22, proud * 1.24, shade(BEAM, 0.92));
    beamBox(at - 0.085, at + 0.085, floor + 0.22, top, proud * 1.08, BEAM);
    if (length / posts < 1.5 || top - base < 1.4) continue;
    if (post > 0) brace(at - 0.08, -1);
    if (post < posts) brace(at + 0.08, 1);
  }
}

/** A window in a side wall, from inside: daylight behind a diamond-lattice leaded frame, over a deep eared sill. */
function sideWindow(b, x, facing, shell, sill, fitted = false) {
  const middle = (shell.back + shell.inner) / 2;
  const inset = x + facing * SIDE_PANE.inset;
  b.use('sky').wall(inset, middle - SIDE_PANE.halfWidth, inset, middle + SIDE_PANE.halfWidth, sill, sill + SIDE_PANE.height, [facing, 0], GLASS);
  b.use('wood');
  const frame = inset + facing * 0.015;
  const layer = (index) => frame + facing * BAR_LAP * index;
  for (const [lap, z0, z1, bottom, top] of [[1, -0.55, -0.44, -0.09, 0.89], [1, 0.44, 0.55, -0.09, 0.89], [2, -0.62, 0.62, 0.8, 0.92], [0, -0.03, 0.03, 0, 0.8], [3, -0.45, 0.45, 0.37, 0.43]]) {
    if (fitted && (bottom < 0 || bottom >= SIDE_PANE.height)) continue;
    b.wall(layer(lap), middle + z0, layer(lap), middle + z1, sill + bottom, sill + top, [facing, 0], BEAM, 0.9);
  }
  // Diamond-lattice diagonal muntin bars inside the window opening.
  for (const [lap, zA, yA, zB, yB] of [[4, -0.44, 0.02, 0, 0.78], [4, 0, 0.02, 0.44, 0.78], [5, -0.44, 0.78, 0, 0.02], [5, 0, 0.78, 0.44, 0.02]]) {
    b.quad(
      [layer(lap), sill + yA, middle + zA],
      [layer(lap), sill + yA + 0.04, middle + zA],
      [layer(lap), sill + yB + 0.04, middle + zB],
      [layer(lap), sill + yB, middle + zB],
      [facing, 0, 0],
      BEAM,
      0.9,
    );
  }
  if (!fitted) b.box(Math.min(x, x + facing * 0.22), Math.max(x, x + facing * 0.22), middle - 0.6, middle + 0.6, sill - 0.13, sill - 0.05, BEAM, { underside: true });
}

function shade(color, factor) {
  return color.map((channel) => channel * factor);
}

/** As high as the shell is clear: a ceiling above its upper floor would be hidden behind it. */
export function roomHeight(building) {
  const clearTo = (building.door.ceiling ?? HOUSE_SHELL.ceiling) - HOUSE_SHELL.ceilingClearance - HOUSE_SHELL.floorOffset;
  return Math.min(clearTo, buildingEntry(building.kind, building.variant).height - 0.2);
}

function standardFrame(b, shell, floor, top, doorTop, hearth, plan) {
  const { x0, x1, back, inner, doorLeft, doorRight } = shell;
  // The hearth's jambs and mantel span ±0.96 of its middle.
  framedWall(b, x0, back, x1, back, [0, 1], floor, top, hearth ? [hearth.x - x0 - 1.06, hearth.x - x0 + 1.06] : null);
  framedWall(b, x0, inner, x0, back, [1, 0], floor, top);
  if (plan.partition) plan.partition(b, floor, top);
  else framedWall(b, x1, back, x1, inner, [-1, 0], floor, top);
  // The front wall, either side of the doorway, and the lintel over it.
  framedWall(b, x0, inner, doorLeft, inner, [0, -1], floor, top);
  framedWall(b, doorRight, inner, x1, inner, [0, -1], floor, top);
  b.use('plaster').wall(doorLeft, inner, doorRight, inner, doorTop, top, [0, -1], DAUB, 0.45);
  b.use('wood');
  b.wall(doorLeft, inner - 0.05, doorRight, inner - 0.05, doorTop, doorTop + 0.16, [0, -1], BEAM, 0.9);
}

/** Absolute heights of a room's floor, ceiling and door head. */
export function roomLevels(building) {
  const floor = building.pad + HOUSE_SHELL.floorOffset;
  const height = roomHeight(building);
  const top = floor + height;
  return { floor, height, top, doorTop: Math.min(top - 0.25, building.pad + building.door.height) };
}

/**
 * Everything seen from inside one house. Returns the plan it was drawn from.
 * `mood` (RoomMood) only applies to a builder that traces the bounce.
 */
export function addRoom(b, building, shell, props, layout = null, mood = NEUTRAL_MOOD) {
  const { x0, x1, back, inner, front, doorLeft, doorRight } = shell;
  const { floor, height, top, doorTop } = roomLevels(building);
  b.wareFinishes = b.fitShelves && Boolean(props);
  const plan = layout ?? planRoom(building, shell, height, b.fitShelves ? b.worktops ?? STANDARD_TOPS : null);
  const pieces = b.fitShelves && plan.windows ? fitWindowShelves(plan.pieces, (back + inner) / 2) : plan.pieces;
  let blockers = pieces;
  if (b.fitShelves && pieces.some(p => p.type === 'shelves')) {
    b.wallShelves = wallShelves(pieces, props, floor);
    blockers = shelfBlockers(pieces, b.wallShelves, floor);
  } else b.wallShelves = [];
  const sources = b.sourceMotion ? resolveEmitters(plan.lights) : plan.lights;
  const lights = (b.bounceSettings ? moodLights(sources, mood) : sources).map((light) => ({ ...light, at: [light.at[0], floor + light.at[1], light.at[2]] }));
  b.enter(building, lights, roomOcclusion(shell, floor, top, blockers), roomShadow(floor, blockers),
    plan.windows ? roomWindowFrame(shell, floor) : null);
  if ((plan.partition || plan.wing) && !(b instanceof RoomSurfaces)) {
    const divider = new RoomSurfaces(null);
    divider.enter(building);
    plan.partition?.(divider, floor, top);
    if (plan.wing) drawWing(divider, plan.wing, floor, top);
    if (b.bounceSettings?.transportGrid) b.divider = divider;
    b.partition = new RoomTracer(divider.positions, divider.indices);
  }
  if (b.bounceSettings) {
    if (layout && b.bounceSettings.shellMap) b.shellMap = { shell, floor, height, settings: b.bounceSettings.shellMap };
    b.splitFire = Boolean(b.bounceSettings.splitFire && lights.some(light => !light.sky));
    const surfaces = new RoomSurfaces(b.bounceSettings.reflectance);
    if (b.bounceSettings.transportGrid) surfaces.boxes = [];
    surfaces.proceduralWear = Boolean(b.bounceSettings.ageing);
    surfaces.fitShelves = b.fitShelves;
    surfaces.worktops = b.worktops;
    surfaces.sealFloor = b.sealFloor;
    if (b.detailContacts?.small) surfaces.collectContacts = b.contacts = new RoomContacts(b.detailContacts.small, floor);
    addRoom(surfaces, building, shell, props, layout);
    b.transportBoxes = surfaces.boxes;
    b.firstFurnitureTriangle = surfaces.firstFurnitureTriangle;
    const splitFire = b.splitFire && lights.some(light => light.hearth);
    b.traceBounce(new RoomBounce(surfaces, (point, n) => b.lightAt(point, n, true), { ...b.bounceSettings, splitFire }, b.partition), mood);
  }

  const hearth = plan.pieces.find(({ type }) => type === 'hearth');
  // Feet wear a path from the door to the fire, or to the back of the room.
  const doorX = (doorLeft + doorRight) / 2;
  const path = b.bounceSettings?.ageing || b.proceduralWear ? null : { from: [doorX, inner], to: hearth ? [hearth.x, Math.min(inner, back + 1.7)] : [doorX, back + 0.8] };
  b.use('wood');
  plankFloor(b, x0, x1, back, inner, floor, PLANKS, Math.round(building.x * 97 + building.z * 59) ^ 0x2f1a3d, path);
  // The ceiling's boards, and the joists that carry them across the room.
  b.slab(x0, x1, back, inner, top, false, shade(PLANKS, 0.7), 0.7);
  if (!layout?.drawFrame) {
    for (let z = back + FRAME.joists / 2; z < inner; z += FRAME.joists) {
      b.box(x0, x1, z - 0.08, z + 0.08, top - JOIST_DROP, top, BEAM, { underside: true, density: 0.9 });
    }
  }
  if (hearth) b.use('stone').slab(hearth.x - 1.2, hearth.x + 1.2, back, Math.min(inner, back + 1.5), floor + 0.012, true, HEARTH_FLAGS, 0.5);

  if (layout?.drawFrame) layout.drawFrame(b, floor, top, doorTop);
  else standardFrame(b, shell, floor, top, doorTop, hearth, plan);
  if (plan.wing) drawWing(b, plan.wing, floor, top);
  b.use('wood');
  // The thickness of the wall in the doorway: both reveals, the soffit and the threshold.
  const reveal = front + 0.08;
  b.wall(doorLeft, inner, doorLeft, reveal, floor, doorTop, [1, 0], BEAM, 0.9);
  b.wall(doorRight, inner, doorRight, reveal, floor, doorTop, [-1, 0], BEAM, 0.9);
  b.slab(doorLeft, doorRight, inner, reveal, doorTop, false, BEAM, 0.9);
  b.use(plan.thresholdMaterial ?? 'stone').slab(doorLeft, doorRight, inner, front + 0.3, floor, true, HEARTH_FLAGS, 0.5);
  if (plan.windows) {
    sideWindow(b, x0, 1, shell, floor + SIDE_PANE.sill, Boolean(layout?.drawFrame));
    if (!plan.partition) sideWindow(b, x1, -1, shell, floor + SIDE_PANE.sill, Boolean(layout?.drawFrame));
  }
  startCraftRoom(b, building, Boolean(layout?.drawFrame));
  if (b.boxes && b instanceof RoomSurfaces) b.firstFurnitureTriangle = b.indices.length / 3;
  const draw = layout?.drawPiece ?? drawPiece;
  b.parts = b.collectContacts ?? b.contacts;
  for (let i = 0; i < pieces.length; i++) {
    b.parts?.beginPiece(b, i);
    draw(b, pieces[i], floor, height, props);
    b.parts?.boundary(b, false);
  }
  b.parts = null;
  if (b.contacts) b.contacts.owner = -1;
  return plan;
}

/**
 * From the street, in the sun like the rest of the house: shadowed doorway
 * void, stone threshold, corbelled timber portal frame and planked open leaf.
 * Lit by the scene, so neither the room's baked light nor its corner occlusion reaches it.
 */
export function addDoorway(b, building, shell, openEntrance, props = null) {
  const { floor, doorTop } = roomLevels(building);
  b.enter(building);
  buildExteriorDoorway(b, building, shell, floor, doorTop, openEntrance, props);
}

export function addHouse(b, building, shell, props, layout = null, mood = undefined) {
  const { openEntrance } = addRoom(b, building, shell, props, layout, mood);
  addDoorway(b, building, shell, openEntrance, props);
}

/**
 * What blocks inside one room, as boxes in the footprint's frame
 * (`[x0, x1, z0, z1, height]`): the pieces of its plan too big to walk through.
 */
export function roomSolids(building, shell) {
  const plan = planRoom(building, shell, roomHeight(building));
  const solids = plan.pieces.filter(({ solid }) => solid).map(({ solid }) => solid);
  if (plan.wing) solids.push(plan.wing);
  return solids;
}

/**
 * @param {object} plan a settlement plan whose buildings carry `door` and `pad`
 * @param {?object} props the scanned prop pack (RoomProps), or null for procedural pieces only
 * @param {?Function} construction optional per-building geometry recipe
 * @param {?object} roomIndex optional frame ranges for nearby detail
 * @returns {?object[]} indexed spatial/material batches (InteriorBuilder),
 *   or null when no house can be entered
 */
export function* settlementInteriorJob(plan, props = null, construction = null, roomIndex = null, profile = null) {
  const builder = new InteriorBuilder();
  const ends = [];
  if (profile) {
    builder.sourceMotion = builder.sealFloor = builder.fitShelves = true;
    builder.standardFill = profile.baseFill;
    builder.worktops = worktopHeights(profile.detail);
  }
  let rooms = 0;
  for (const building of plan.buildings) {
    const shell = houseShell(building);
    if (shell) {
      addHouse(builder, building, shell, props, construction?.(building, shell));
      roomIndex?.record(builder.batches, building, shell);
      if (profile && roomIndex && profile.mode !== 'base') {
        roomIndex.rooms.at(-1).lightRanges = lightRanges(builder.batches.batches, ends);
      }
      rooms += 1;
    }
    yield;
  }
  return rooms > 0 ? yield* builder.arraysJob() : null;
}

/** Only the street side of every open door; the rooms behind them arrive by cell (InteriorCellStreamer). */
export function* settlementDoorwayJob(plan, props = null, cellMetres = undefined) {
  const builder = new InteriorBuilder({ cellMetres });
  for (const building of plan.buildings) {
    const shell = houseShell(building);
    if (shell) addDoorway(builder, building, shell, false, props);
    yield;
  }
  return yield* builder.arraysJob();
}

export function settlementInteriorArrays(plan) { return drainJob(settlementInteriorJob(plan)); }
