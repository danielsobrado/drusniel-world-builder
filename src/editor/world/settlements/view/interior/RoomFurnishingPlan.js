import { authoredProps } from '../../authoredProps.generated.js';
import { ALTAR_CLOTH, STANDARD_TOPS } from './Worktops.js';

/**
 * The pieces a room plan adds for the authored furnishings (RoomFurnishings):
 * a wardrobe by a home's bed, a study's bookcase and writing, wares on a bar or
 * a shop's counter, the Book and braziers of a chapel, a torch by a smithy's
 * anvil. The rows deciding who gets which are `interior.rooms` of
 * config/authored-props.yaml.
 *
 * They are listed after the room's own pieces and decided by their own hash of
 * the building, so they never move what a room already held: where one would
 * stand in something, RoomPlan.withoutOverlaps leaves it out.
 */

const RULES = authoredProps.interior.rooms;

/** A stable number in [0, 1) for a building and a question about it. */
export function roomHash(building, salt) {
  const value = Math.sin(building.x * 12.9898 + building.z * 78.233 + salt * 37.719) * 43758.5453;
  return value - Math.floor(value);
}

const solid = (x0, x1, z0, z1, height) => [Math.min(x0, x1), Math.max(x0, x1), Math.min(z0, z1), Math.max(z0, z1), height];

/** The building's wealth tier (SettlementArchitectureGrammar); a plan without one is common. */
export const wealthOf = (building) => building.grammar?.wealthTier ?? 'common';

const allows = (rule, building, salt) => (!rule.wealth || rule.wealth.includes(wealthOf(building)))
  && roomHash(building, salt) < (rule.share ?? 1);

/** A tall piece standing against the side wall at `wallX`, its face to the room, centred at `z`. */
function againstSide(type, wallX, side, z, { width, depth, height }) {
  const x = wallX - side * depth / 2;
  return { type, x, z, width, depth, height, facing: [-side, 0], solid: solid(wallX, wallX - side * depth, z - width / 2, z + width / 2, height) };
}

function dwelling(room, building, pieces) {
  const added = [];
  const bed = pieces.find(({ type }) => type === 'bed');
  const chest = pieces.find(({ type }) => type === 'chest');
  if (bed && room.width >= RULES.wardrobe.minWidth && room.depth >= RULES.wardrobe.minDepth && allows(RULES.wardrobe, building, 1)) {
    const side = bed.x < room.middleX ? -1 : 1;
    const wallX = side < 0 ? room.x0 : room.x1;
    const z = (chest ? chest.solid[3] : bed.solid[3]) + 0.7;
    if (z + 0.6 <= room.inner - 0.1) added.push(againstSide('wardrobe', wallX, side, z, { width: 1.1, depth: 0.62, height: 1.9 }));
  }
  const banner = pieces.find(({ type }) => type === 'banner');
  const table = pieces.find(({ type }) => type === 'table');
  if (banner && table && room.width >= RULES.study.minWidth && room.depth >= RULES.study.minDepth && allows(RULES.study, building, 2)) {
    // The bookcase stands where the banner hung, so it takes the banner's place.
    const side = banner.facing[0] < 0 ? 1 : -1;
    added.push({ ...againstSide('bookcase', side < 0 ? room.x0 : room.x1, side, banner.z, { width: 0.9, depth: 0.45, height: 2.1 }), replaces: banner });
    added.push({ type: 'writing', x: table.x, z: table.z - table.depth * 0.22, y: table.top ?? STANDARD_TOPS.table });
  }
  return added;
}

function tavern(room, building, pieces) {
  const bar = pieces.find(({ type, crosswise }) => type === 'counter' && !crosswise);
  if (!bar || !allows(RULES.wares, building, 3)) return [];
  const length = bar.z1 - bar.z0 - 0.5;
  return [{ type: 'wares', x: bar.x - 0.08, z: (bar.z0 + bar.z1) / 2, along: 'z', length, count: Math.max(1, Math.floor(length / 0.55)), y: bar.top ?? STANDARD_TOPS.counter }];
}

function trade(room, building, pieces) {
  const counter = pieces.find(({ type, crosswise }) => type === 'counter' && crosswise);
  if (!counter || !allows(RULES.wares, building, 3)) return [];
  // The goods keep clear of the light standing among them.
  const clear = pieces.filter(({ type }) => type === 'candle').map(({ x }) => x);
  return [{ type: 'wares', clear, x: counter.x + 0.15, z: counter.z, along: 'x', length: Math.min(1.5, (counter.x1 - counter.x0) * 0.6), count: 6, goods: 'shop', y: counter.top ?? STANDARD_TOPS.counter }];
}

function chapel(room, building, pieces) {
  const altar = pieces.find(({ type }) => type === 'altar');
  if (!altar) return [];
  const added = [];
  if (allows(RULES.chapelBook, building, 4)) added.push({ type: 'book', x: altar.x, z: altar.z, y: altar.solid[4] + ALTAR_CLOTH });
  if (room.width >= RULES.braziers.minWidth) {
    for (const side of [-1, 1]) {
      const x = altar.x + side * 2;
      added.push({ type: 'brazier', x, z: altar.z, solid: solid(x - 0.36, x + 0.36, altar.z - 0.36, altar.z + 0.36, 0.95) });
    }
  }
  return added;
}

function smithy(room, building, pieces) {
  const anvil = pieces.find(({ type }) => type === 'anvil');
  if (!anvil || !allows(RULES.torch, building, 5)) return [];
  const x = anvil.x + 1.1, z = anvil.z - 0.55;
  return [{ type: 'torch', x, z, solid: solid(x - 0.17, x + 0.17, z - 0.17, z + 0.17, 1.75) }];
}

const BY_KIND = { chapel, tavern, shop: trade, bakery: trade, smithy };
const HOMES = new Set(['house', 'townhouse', 'farmhouse']);

/**
 * The furnishings' pieces for a room already planned: `pieces` are its own,
 * before overlaps are taken out. A piece that `replaces` another leaves that one out.
 */
export function furnishRoom(room, building, pieces) {
  const furnish = BY_KIND[building.kind] ?? (HOMES.has(building.kind) || !building.kind ? dwelling : null);
  if (!furnish) return pieces;
  const added = furnish(room, building, pieces);
  const replaced = new Set(added.map(({ replaces }) => replaces).filter(Boolean));
  const wealth = wealthOf(building);
  // A carpet is laid only in the homes that can afford one (RoomFurnishings reads it off the rug).
  return [...pieces.filter((piece) => !replaced.has(piece)), ...added.map(({ replaces, ...piece }) => piece)]
    .map((piece) => (piece.type === 'rug' ? { ...piece, wealth } : piece));
}

/** What a furnishing piece lights: braziers and a torch burn, and the room is lit by them like its hearth. */
export function furnishingLights(piece, fire) {
  if (piece.type === 'brazier') return [{ at: [piece.x, 1.1, piece.z], color: fire, strength: 1.2, radius: 1.3 }];
  if (piece.type === 'torch') return [{ at: [piece.x, 1.85, piece.z], color: fire, strength: 0.8, radius: 1.1 }];
  return [];
}
