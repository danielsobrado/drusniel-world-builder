import { authoredProps } from '../../authoredProps.generated.js';
import { bowlFlame, candleFlame } from './HearthFire.js';
import { STANDARD_TOPS } from './Worktops.js';
import { emit, facingYaw, hash, place } from './RoomProps.js';
import { turnedWare } from './TurnedWare.js';

/**
 * The Sketchfab furnishings (interior-furnishings.glb) in a room: which piece of
 * a room plan each stands in for, and the pieces only they draw (wardrobes,
 * bookcases, writing, wares, braziers, a smithy's torch).
 *
 * The rows are config/authored-props.yaml. A stand-in takes `share` of its
 * pieces, chosen by each piece's spot, so the same house is furnished the same
 * on every visit and the rest keep their craft or procedural piece. Light stays
 * the plan's (RoomPlan.lightsOf): a lamp or brazier is geometry and a flame
 * card, never a scene light.
 */

const { standIns, pieces: PIECES, rooms: ROOMS } = authoredProps.interior;
/** Metres of the scene's carpets, across and deep, that its cushions were laid out over. */
const CUSHION_SPREAD = Object.freeze([1.626, 2.319]);
const SALT = 0x6f;
/** The anvil's stump, as the plan's own anvil stands on one, and its wood: a tint over the town's timber. */
const ANVIL_STUMP = 0.44;
const STUMP = [0.36, 0.23, 0.14];

/** A shop's own turned ware: round and glazed, where the pack's few-sided jars show their corners a pace away. */
const TURNED_SHARE = 0.7;
const GLAZES = [[0.24, 0.09, 0.04], [0.27, 0.17, 0.085], [0.06, 0.1, 0.06], [0.13, 0.065, 0.04], [0.07, 0.095, 0.12]];
const TURNED = [['pot', 1, 1], ['pot', 0.78, 1.45], ['bowl', 1.15, 1], ['pot', 1.2, 0.8], ['cup', 1, 0.8]];

function turned(b, x, y, z, salt) {
  const roll = (offset) => hash(x + offset, z - offset, 21 + salt);
  const [role, wide, tall] = TURNED[Math.floor(roll(0) * TURNED.length) % TURNED.length];
  const scale = 0.62 + roll(1) * 0.3;
  const tint = GLAZES[Math.floor(roll(2) * GLAZES.length) % GLAZES.length];
  emit(b, { prop: { ...turnedWare(role), tint }, x, y, z, yaw: roll(3) * 6, scale: [wide * scale, tall * scale, wide * scale] });
}

/** Spot-picked key of `keys` that the pack holds, or null. */
function pick(pack, keys, p, salt = 0) {
  const held = keys.filter((key) => pack.has(key));
  return held.length ? held[Math.floor(hash(p.x, p.z, salt + 17) * held.length) % held.length] : null;
}

/** Whether a stand-in rule takes this piece: its share, by spot, within the wealth it is limited to. */
function takes(rule, p, salt) {
  if (rule.wealth && !rule.wealth.includes(p.wealth)) return false;
  return hash(p.x, p.z, SALT + salt) < rule.share;
}

/**
 * Stand `key` at (x, y, z), its front toward `facing` ([fx, fz] in the room's frame),
 * stretched to `[w, h, d]`: `w` across the room's x, `d` along its z, whatever way it is turned.
 */
function fit(b, pack, key, x, y, z, facing, [w, h, d], options = {}) {
  const yaw = facingYaw(facing[0], facing[1]);
  const across = Math.abs(Math.sin(yaw)) > 0.5;
  return place(b, pack, key, x, y, z, { yaw, box: across ? [d, h, w] : [w, h, d], ...options });
}

/** Facing for a symmetric piece (a table, a bench) whose long side must run the way the room's box does. */
function lengthwise(prop, w, d) {
  const longZ = prop.size[2] > prop.size[0];
  return longZ === (w >= d) ? [1, 0] : [0, 1];
}

/** The highest point of a prop in the room: where its wick or its bowl is. */
const WICKS = new WeakMap();
function wickOf(prop, x, y, z, yaw, [sx, sy, sz]) {
  let top = WICKS.get(prop);
  if (!top) {
    const at = [0, -Infinity, 0];
    for (let index = 0; index < prop.positions.length; index += 3) {
      if (prop.positions[index + 1] > at[1]) at.splice(0, 3, prop.positions[index], prop.positions[index + 1], prop.positions[index + 2]);
    }
    WICKS.set(prop, top = at);
  }
  // InteriorBuilder.mesh's transform: the prop's z is mirrored into the room's.
  const px = top[0] * sx, pz = -top[2] * sz, cos = Math.cos(yaw), sin = Math.sin(yaw);
  return [x + cos * px + sin * pz, y + top[1] * sy, z - sin * px + cos * pz];
}

/** Draw a placed prop's flame at its highest point. */
function lightWick(b, placed, flame = candleFlame) {
  if (!placed || placed === true) return;
  const [x, y, z] = wickOf(placed.prop, placed.x, placed.y, placed.z, placed.yaw, placed.scale);
  flame(b, x, y, z);
}

/** `place` returns `true` outside a fitted bake; the wick needs the pose, so it is rebuilt there. */
function posed(b, pack, key, x, y, z, yaw, height) {
  const prop = pack.get(key);
  const placed = place(b, pack, key, x, y, z, { yaw, height });
  if (!placed) return null;
  if (placed !== true) return placed;
  const scale = height / prop.size[1];
  return { prop, x, y, z, yaw, scale: [scale, scale, scale] };
}

/** Books lying on a shelf piece's boards, a few to a board. */
function shelfBooks(b, pack, shelf, x, floor, z, facing, width, height, depth) {
  if (!shelf.shelves?.length) return;
  const scaleY = height / shelf.size[1];
  shelf.shelves.forEach((level, row) => {
    for (let slot = -1; slot <= 1; slot += 1) {
      const spot = { x: x + slot * 0.3, z: z + row };
      if (hash(spot.x, spot.z, row) < 0.35) continue;
      const key = pick(pack, PIECES.shelfBooks, spot, row);
      if (!key) continue;
      const along = facing[0] ? [0, slot * width * 0.28] : [slot * width * 0.28, 0];
      place(b, pack, key, x + along[0], floor + level * scaleY, z + along[1],
        { yaw: hash(spot.x, spot.z, 5) * 0.6 - 0.3 + facingYaw(facing[0], facing[1]), width: Math.min(0.34, depth * 0.9), height: 0.12 });
    }
  });
}

const STAND_IN = {
  bed(b, p, floor, pack) {
    if (!takes(standIns.bed, p, 1)) return false;
    const key = pick(pack, standIns.bed.props, p);
    return Boolean(key && fit(b, pack, key, p.x + 0.5, floor, p.z + 1, [0, 1], [1.02, 0.95, 2.04]));
  },
  chest(b, p, floor, pack) {
    if (!takes(standIns.chest, p, 2)) return false;
    const key = pick(pack, standIns.chest.props, p);
    return Boolean(key && fit(b, pack, key, p.x, floor, p.z, [0, 1], [0.86, 0.56, 0.56]));
  },
  table(b, p, floor, pack) {
    if (!takes(standIns.table, p, 3)) return false;
    // The long table where the room lays a long one: a tavern's.
    const key = p.width >= 1.6 && pack.has('table-long') ? 'table-long' : pick(pack, standIns.table.props, p);
    if (!key) return false;
    const top = p.top ?? STANDARD_TOPS.table;
    return Boolean(fit(b, pack, key, p.x, floor, p.z, lengthwise(pack.get(key), p.width, p.depth), [p.width, top, p.depth]));
  },
  bench(b, p, floor, pack) {
    const rule = p.back ? standIns.pew : standIns.bench;
    if (!takes(rule, p, p.back ? 4 : 5)) return false;
    const key = pick(pack, rule.props, p);
    if (!key) return false;
    // A pew's back is to the door, its sitter faces the altar; a plain bench is either way about.
    if (p.back) return Boolean(fit(b, pack, key, p.x, floor, p.z, [0, -1], [p.length, 0.95, 0.5]));
    return Boolean(fit(b, pack, key, p.x, floor, p.z, lengthwise(pack.get(key), p.length, 0.34), [p.length, 0.46, 0.34]));
  },
  counter(b, p, floor, pack) {
    // The pack's bar is one block of a shared atlas: across a shop, seen from a pace away, it is a brown blur.
    if (p.crosswise || !takes(standIns.counter, p, 6)) return false;
    const key = pick(pack, standIns.counter.props, p);
    if (!key) return false;
    const top = p.top ?? STANDARD_TOPS.counter;
    // The serving side faces the room: +x for a counter along a side wall.
    return Boolean(fit(b, pack, key, p.x, floor, (p.z0 + p.z1) / 2, [1, 0], [0.5, top, p.z1 - p.z0]));
  },
  pot(b, p, floor, pack) {
    if (!takes(standIns.pot, p, 7)) return false;
    const key = pick(pack, standIns.pot.props, p);
    // Stood in the fire on its own legs, where the pot would hang over it.
    return Boolean(key && place(b, pack, key, p.x, floor, p.z + 0.05, { yaw: hash(p.x, p.z) * 6, height: 0.56 }));
  },
  candle(b, p, floor, pack) {
    if (!takes(standIns.candle, p, 8)) return false;
    const key = pick(pack, standIns.candle.props, p);
    if (!key) return false;
    const placed = posed(b, pack, key, p.x, floor + p.y, p.z, hash(p.x, p.z, 2) * 6, key === 'lantern' ? 0.32 : 0.2);
    if (!placed) return false;
    // A lantern's flame burns inside its glass, half way up; a candle's on its tallest wick.
    if (key === 'lantern') candleFlame(b, p.x, floor + p.y + 0.11, p.z);
    else lightWick(b, placed);
    return true;
  },
  sconce(b, p, floor, pack) {
    if (!takes(standIns.sconce, p, 9)) return false;
    const key = pick(pack, standIns.sconce.props, p);
    if (!key) return false;
    const [fx, fz] = p.facing;
    const prop = pack.get(key);
    const height = 0.36;
    const out = prop.size[2] * height / prop.size[1] / 2;
    const placed = posed(b, pack, key, p.x + fx * out, floor + p.y - 0.12, p.z + fz * out, facingYaw(fx, fz), height);
    lightWick(b, placed);
    return Boolean(placed);
  },
  tableware(b, p, floor, pack) {
    if (!takes(standIns.tableware, p, 12)) return false;
    const y = floor + p.y, turn = hash(p.x, p.z, 14) * 6;
    const plate = pack.has('plate') && place(b, pack, 'plate', p.x, y, p.z, { yaw: turn, width: 0.22 });
    const mug = pack.has('mug') && place(b, pack, 'mug', p.x + 0.2, y, p.z - 0.06, { yaw: turn + 1.3, height: 0.1 });
    return Boolean(plate || mug);
  },
  // Floor pieces, each inside the plan's own solid or loose footprint (RoomPlan): they never move it.
  cask(b, p, floor, pack) {
    if (!takes(standIns.cask, p, 18)) return false;
    const key = pick(pack, standIns.cask.props, p);
    // 0.58 m across, under the 0.6 m solid; staves turned by spot, so a row is not one cask repeated.
    return Boolean(key && place(b, pack, key, p.x, floor, p.z, { yaw: hash(p.x, p.z, 18) * 6, width: 0.58, height: 0.78 }));
  },
  anvil(b, p, floor, pack) {
    if (!takes(standIns.anvil, p, 19)) return false;
    const key = pick(pack, standIns.anvil.props, p);
    if (!key) return false;
    // The iron on its stump, its horn along the room's x as the solid runs, its face at the solid's 0.7 m.
    b.use('wood').prism(p.x, p.z, 0.19, floor, floor + ANVIL_STUMP, STUMP, { sides: 10 });
    return Boolean(place(b, pack, key, p.x, floor + ANVIL_STUMP, p.z, { yaw: hash(p.x, p.z, 19) < 0.5 ? 0 : Math.PI, width: 0.56, height: 0.7 - ANVIL_STUMP }));
  },
  stool(b, p, floor, pack) {
    if (!takes(standIns.stool, p, 20)) return false;
    const key = pick(pack, standIns.stool.props, p);
    // Inside the stool's 0.38 m of loose floor, a seat's height.
    return Boolean(key && place(b, pack, key, p.x, floor, p.z, { yaw: hash(p.x, p.z, 20) * 6, width: 0.37, height: 0.46 }));
  },
  bucket(b, p, floor, pack) {
    if (!takes(standIns.bucket, p, 21)) return false;
    const key = pick(pack, standIns.bucket.props, p);
    // Its handle laid down within the bucket's 0.3 m of loose floor.
    return Boolean(key && place(b, pack, key, p.x, floor, p.z, { yaw: hash(p.x, p.z, 21) * 6, width: 0.3, height: 0.3 }));
  },
  rug(b, p, floor, pack) {
    // A long aisle takes the drawn runner: the carpet would stretch to three times its length.
    if (p.fur || p.depth > p.width * 1.5 || !takes(standIns.rug, p, 10)) return false;
    const key = pick(pack, standIns.rug.props, p);
    if (!key) return false;
    const scale = [p.width / CUSHION_SPREAD[0], 1, p.depth / CUSHION_SPREAD[1]];
    if (!place(b, pack, key, p.x, floor + 0.004, p.z, { box: [p.width, 0.013, p.depth] })) return false;
    // Cushions spread over the carpet as they were authored over theirs.
    const cushions = pack.get('cushions');
    if (cushions && hash(p.x, p.z, SALT + 11) < ROOMS.cushions.share) {
      place(b, pack, 'cushions', p.x, floor + 0.012, p.z,
        { box: [cushions.size[0] * scale[0], cushions.size[1], cushions.size[2] * scale[2]] });
    }
    return true;
  },
};

/** Pieces only the pack draws (RoomPlan adds them): false leaves them to the plain stand-in. */
const ADDED = {
  wardrobe(b, p, floor, pack) {
    const key = pick(pack, PIECES.wardrobe, p);
    if (!key) return false;
    const box = wardrobeBox(pack.get(key), p);
    // Back to the wall: a smaller piece than the plan's box stands off the room.
    const x = p.x + p.facing[0] * (p.depth - (p.facing[0] ? box[0] : box[2])) / -2;
    const placed = fit(b, pack, key, x, floor, p.z, p.facing, box);
    // A hand mirror left on a low chest of drawers.
    if (placed && key === 'drawer' && pack.has('mirror')) {
      place(b, pack, 'mirror', x, floor + box[1], p.z + 0.1, { yaw: hash(p.x, p.z, 3) * 6, width: 0.26 });
    }
    return Boolean(placed);
  },
  bookcase(b, p, floor, pack) {
    const key = pick(pack, PIECES.bookcase, p);
    if (!key) return false;
    const prop = pack.get(key);
    const height = Math.min(p.height, prop.size[1]);
    const depth = Math.min(p.depth, prop.size[2] * height / prop.size[1]);
    const placed = fit(b, pack, key, p.x, floor, p.z, p.facing, [p.facing[0] ? depth : p.width, height, p.facing[0] ? p.width : depth]);
    // The empty shelf is stocked from the pack's own books.
    if (placed && key === 'library-shelf') shelfBooks(b, pack, prop, p.x, floor, p.z, p.facing, p.width, height, depth);
    return Boolean(placed);
  },
  writing(b, p, floor, pack) {
    const y = floor + p.y;
    const open = pack.has('book-open') && place(b, pack, 'book-open', p.x, y, p.z, { yaw: Math.PI + (hash(p.x, p.z) - 0.5) * 0.4, width: 0.4 });
    if (pack.has('scroll')) place(b, pack, 'scroll', p.x + 0.32, y, p.z + 0.12, { yaw: hash(p.x, p.z, 4) * 3, width: 0.3 });
    const side = pick(pack, PIECES.writingSide, p, 6);
    if (side) place(b, pack, side, p.x - 0.34, y, p.z - 0.05, { yaw: hash(p.x, p.z, 6) * 6, width: side === 'book-stack' ? 0.22 : 0.3 });
    return Boolean(open);
  },
  wares(b, p, floor, pack) {
    const y = floor + p.y;
    let placed = false;
    for (let index = 0; index < p.count; index += 1) {
      const t = (index + 0.5) / p.count - 0.5;
      const spot = p.along === 'z' ? { x: p.x, z: p.z + t * p.length } : { x: p.x + t * p.length, z: p.z };
      if (p.clear?.some((x) => Math.abs(x - spot.x) < 0.24)) continue;
      if (hash(spot.x, spot.z, 12) < (p.goods === 'shop' ? 0.1 : 0.25)) continue;
      if (p.goods === 'shop' && hash(spot.x, spot.z, 14) < TURNED_SHARE) {
        turned(b, spot.x, y, spot.z + (hash(spot.z, spot.x, 16) - 0.5) * 0.16, index);
        placed = true;
        continue;
      }
      const key = pick(pack, p.goods === 'shop' ? PIECES.shopWares : PIECES.wares, spot, index);
      if (key) placed = Boolean(place(b, pack, key, spot.x, y, spot.z, { yaw: hash(spot.x, spot.z, 13) * 6, height: 0.2 + hash(spot.z, spot.x) * 0.14 })) || placed;
    }
    return placed;
  },
  book(b, p, floor, pack) {
    const placed = Boolean(pack.has('book-open') && place(b, pack, 'book-open', p.x, floor + p.y, p.z, { yaw: Math.PI, width: 0.42 }));
    const cup = pick(pack, PIECES.chalice, p);
    if (placed && cup) place(b, pack, cup, p.x + 0.4, floor + p.y, p.z - 0.05, { yaw: hash(p.x, p.z, 15) * 6, height: 0.2 });
    return placed;
  },
  brazier(b, p, floor, pack) {
    const placed = posed(b, pack, pick(pack, PIECES.brazier, p) ?? '', p.x, floor, p.z, hash(p.x, p.z) * 6, 0.95);
    if (!placed) return false;
    bowlFlame(b, p.x, floor + 0.82, p.z, 0.32);
    return true;
  },
  torch(b, p, floor, pack) {
    const placed = posed(b, pack, pick(pack, PIECES.torch, p) ?? '', p.x, floor, p.z, hash(p.x, p.z) * 6, 1.75);
    lightWick(b, placed, (bb, x, y, z) => bowlFlame(bb, x, y - 0.04, z, 0.16));
    return Boolean(placed);
  },
};

/** A wardrobe's box in the room's axes: as large as the plan allows, its own proportions kept. */
function wardrobeBox(prop, p) {
  const scale = Math.min(p.width / prop.size[0], p.height / prop.size[1], p.depth / prop.size[2]);
  const [w, h, d] = prop.size.map((v) => v * scale);
  return p.facing[0] ? [d, h, w] : [w, h, d];
}

/**
 * Draw `piece` from the furnishings pack if one stands in for it. Returns false
 * to leave it to the scans, the craft pieces or the procedural drawing.
 */
export function drawFurnishing(builder, piece, floor, pack) {
  const draw = pack && (STAND_IN[piece.type] ?? ADDED[piece.type]);
  return Boolean(draw && draw(builder, piece, floor, pack.props));
}

/** The pieces only furnishings draw, for the room plan's own fallbacks. */
export const FURNISHED_PIECES = Object.freeze(Object.keys(ADDED));
