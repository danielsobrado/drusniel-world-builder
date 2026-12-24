import { SHELF_HEIGHT, SIDE_THICKNESS, shelfUnits } from './RoomShelves.js';
import { seatScan, SHELF_STEP } from './ScanSupport.js';
import { turnedWare } from './TurnedWare.js';
import { refineReceiver } from './ScanReceiver.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Scanned props (Poly Haven, CC0) that stand in for the procedural pieces of a
 * room plan: crates, stools, tableware, the shield, shelves and their wares.
 *
 * One pack (tools/blender/interior_props), fetched the first time a town is
 * approached and kept: every mesh in one GLB, one albedo atlas between them.
 * A prop is copied into the room's batches through the builder like any other
 * piece, so it takes the room's baked light, occlusion and shadow, and costs
 * no draw of its own. Without the pack, rooms keep their procedural pieces.
 */

export const INTERIOR_PROP_PACK = 'assets/settlement-props/interior-props.glb';
/** The Sketchfab furnishings (RoomFurnishings), baked into their own atlas and drawn in the `furnishings` slot. */
export const INTERIOR_FURNISHINGS_PACK = 'assets/settlement-props/interior-furnishings.glb';
const WHITE = Object.freeze([1, 1, 1]);

let loading = null;

/** Where an upward face covers a good share of a prop: the shelves a piece of furniture offers. */
export function shelfLevels(positions, normals, indices, height) {
  const bins = new Map();
  for (let index = 0; index < indices.length; index += 3) {
    const [a, b, c] = [indices[index] * 3, indices[index + 1] * 3, indices[index + 2] * 3];
    // Decimation smooths a board's edge normals, so the face is judged by their mean.
    if (normals[a + 1] + normals[b + 1] + normals[c + 1] < 2.1) continue;
    const ux = positions[b] - positions[a], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vz = positions[c + 2] - positions[a + 2];
    const bin = Math.round((positions[a + 1] + positions[b + 1] + positions[c + 1]) / 3 / SHELF_STEP);
    bins.set(bin, (bins.get(bin) ?? 0) + Math.abs(ux * vz - uz * vx) / 2);
  }
  const most = Math.max(0, ...bins.values());
  const levels = [];
  for (const bin of [...bins.keys()].sort((a, b) => a - b)) {
    const y = bin * SHELF_STEP;
    if (bins.get(bin) < most * 0.25 || y < 0.03 || y > height * 0.92) continue;
    // One board can straddle two bins.
    if (levels.length && y - levels[levels.length - 1] < SHELF_STEP * 1.5) continue;
    levels.push(y);
  }
  return levels;
}

function propOf(mesh) {
  const { geometry } = mesh;
  const positions = geometry.attributes.position.array;
  const normals = geometry.attributes.normal.array;
  const indices = geometry.index.array;
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const size = [max.x - min.x, max.y - min.y, max.z - min.z];
  // Pieces are scaled by their size: a flat carpet's height of 0 made the whole room batch NaN, and it vanished.
  return { positions, normals, minY: min.y, minZ: min.z, uvs: geometry.attributes.uv.array, indices, size: size.map((metres) => Math.max(metres, 1e-3)), shelves: shelfLevels(positions, normals, indices, size[1]) };
}

export function interiorPropPack(scene) {
  const props = new Map();
  let color = null;
  scene.traverse((node) => {
    if (!node.isMesh) return;
    props.set(node.name, propOf(node));
    color ??= node.material.map;
  });
  if (color) color.anisotropy = 8;
  return { props, surface: color ? { color } : null };
}

function loadPack(url) {
  return new GLTFLoader().loadAsync(url).then(({ scene }) => interiorPropPack(scene)).catch((error) => {
    // A pack that loads but will not parse falls back too: a rejection would leave towns waiting on it forever.
    console.warn(`Interior pack ${url} is not built; rooms keep their procedural pieces.`, error);
    return null;
  });
}

/** Both packs in one map: furnishings are marked with their own slot. */
export function mergePacks(scans, furnishings) {
  if (!scans && !furnishings) return null;
  const props = new Map(scans?.props ?? []);
  for (const [key, prop] of furnishings?.props ?? []) props.set(key, { ...prop, slot: 'furnishings' });
  return { props, surface: scans?.surface ?? null, furnishings: furnishings?.surface ?? null };
}

/**
 * The packs, `{ props: Map<key, prop>, surface: { color }, furnishings: { color } }`, or null when
 * neither is built.
 */
export function loadInteriorProps(baseUrl = '/') {
  const base = baseUrl.replace(/\/?$/, '/');
  loading ??= Promise.all([loadPack(`${base}${INTERIOR_PROP_PACK}`), loadPack(`${base}${INTERIOR_FURNISHINGS_PACK}`)])
    .then(([scans, furnishings]) => mergePacks(scans, furnishings));
  return loading;
}

/** A stable number in [0, 1) for a spot in a room. */
export const hash = (x, z, salt = 0) => {
  const value = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453;
  return value - Math.floor(value);
};

/** The yaw that turns a scan's front (+z) to face `[fx, fz]` in the room's frame. */
export const facingYaw = (fx, fz) => Math.atan2(-fx, -fz);

/** The batch a prop is drawn in: a tinted scan in `plain`, else its pack's own slot. */
const slotOf = (prop) => (prop.tint ? 'plain' : prop.slot ?? 'props');

export function emit(b, { prop, x, y, z, yaw, scale, hits }) {
  b.use(slotOf(prop)).mesh(refineReceiver(prop, scale, hits), x, y, z, yaw, scale, prop.tint ?? WHITE);
}

/**
 * Stand `key` at (x, y, z), turned by `yaw`, uniformly scaled to fit inside
 * `width` across and `height` up; or stretched to exactly `[w, h, d]` by `box`.
 * Fitted supports defer emission until all supported items have supplied their bearing points.
 */
export function place(b, props, key, x, y, z, { yaw = 0, width = Infinity, height = Infinity, box = null, support, level, vessel, defer = false } = {}) {
  const prop = b.fitShelves && vessel ? turnedWare(vessel) : props.get(key);
  if (!prop) return null;
  const [sx, sy, sz] = prop.size;
  let scale;
  if (box) scale = [box[0] / sx, box[1] / sy, box[2] / sz];
  else {
    const uniform = Math.min(prop.tint ? 1 : Infinity, width / Math.max(sx, sz), height / sy);
    scale = [uniform, uniform, uniform];
  }
  if (!b.fitShelves) {
    b.use(slotOf(prop)).mesh(prop, x, y, z, yaw, scale, WHITE);
    return true;
  }
  const placement = { prop, x, y: y - (prop.minY ?? 0) * scale[1], z, yaw, scale };
  if (support && !seatScan(support, placement, level, level === undefined ? undefined : SIDE_THICKNESS)) return null;
  if (!defer) emit(b, placement);
  return placement;
}

/** A small thing set down on a surface: picked by the spot, so the same room keeps the same things. */
const WARES = [
  ['pot-clay-01', 'pot'], ['bowl-wood-01', 'bowl'], ['basket-01'],
  ['goblets-01', 'cup'], ['bucket-01'], ['plate-wood-01', 'plate'],
];

/** Metres of shelf to one ware, and the share of places left bare. */
const WARE_PITCH = 0.34;
const BARE_SHARE = 0.22;

const STAND_IN = {
  crate(b, p, floor, props) {
    const key = hash(p.x, p.z, 1) < 0.5 ? 'crate-01' : 'crate-02';
    return place(b, props, key, p.x, floor, p.z, { yaw: Math.round(hash(p.x, p.z) * 4) * Math.PI / 2, width: 0.8, height: 0.55 }) !== null;
  },
  stool(b, p, floor, props) {
    return place(b, props, 'stool-01', p.x, floor, p.z, { yaw: hash(p.x, p.z) * Math.PI * 2, box: [0.38, 0.46, 0.3] }) !== null;
  },
  bucket(b, p, floor, props) {
    return place(b, props, 'bucket-01', p.x, floor, p.z, { yaw: hash(p.x, p.z) * Math.PI * 2, height: 0.42 }) !== null;
  },
  basket(b, p, floor, props) {
    return place(b, props, 'basket-01', p.x, floor, p.z, { yaw: hash(p.x, p.z) * Math.PI * 2, width: 0.5 }) !== null;
  },
  tableware(b, p, floor, props) {
    const y = floor + p.y;
    const pick = hash(p.x, p.z, 2);
    const plate = place(b, props, pick < 0.5 ? 'plate-wood-01' : 'board-wood-01', p.x, y, p.z, { yaw: pick * 6, width: 0.3, vessel: pick < 0.5 ? 'plate' : null, defer: b.fitShelves });
    if (!plate) return false;
    if (pick < 0.5) place(b, props, 'bowl-wood-01', p.x + 0.02, y + 0.02, p.z + 0.01, { yaw: pick * 9, width: 0.16, vessel: 'bowl', support: plate });
    if (b.fitShelves) emit(b, plate);
    place(b, props, pick < 0.6 ? 'goblets-01' : 'pot-clay-01', p.x + 0.28, y, p.z + 0.06, { yaw: pick * 13, width: 0.26, height: 0.22, vessel: pick < 0.6 ? 'cup' : 'pot' });
    return true;
  },
  shield(b, p, floor, props) {
    const key = 'shield-kite-01';
    const prop = props.get(key);
    if (!prop) return false;
    const [fx, fz] = p.facing;
    const height = 0.9 * (p.scale ?? 1);
    const offset = -(prop.minZ ?? -prop.size[2] / 2) * height / prop.size[1];
    return place(b, props, key, p.x + fx * offset, floor + p.y - height / 2, p.z + fz * offset,
      { yaw: facingYaw(fx, fz), height }) !== null;
  },
  shelves(b, p, floor, props) {
    const prop = props.get('bookshelf-01');
    if (!prop) return false;
    const length = p.z1 - p.z0;
    const units = p.units ?? shelfUnits(length);
    const unit = length / units;
    const depth = 0.36;
    const x = p.x + p.facing * depth / 2;
    const yaw = facingYaw(p.facing, 0);
    const height = p.height ?? SHELF_HEIGHT;
    const scaleY = height / prop.size[1];
    for (let index = 0; index < units; index += 1) {
      const z = p.z0 + unit * (index + 0.5);
      const shelf = place(b, props, 'bookshelf-01', x, floor, z, { yaw, box: [unit, height, depth], defer: b.fitShelves });
      // What a shop keeps on them.
      const levels = prop.shelves.map((level) => level * scaleY);
      const slots = Math.max(1, Math.round(unit / WARE_PITCH));
      levels.forEach((level, row) => {
        const gap = (levels[row + 1] ?? height) - level;
        for (let slot = 0; slot < slots; slot += 1) {
          const pick = hash(x, z, row + slot * 17);
          // Wares are the dearest vertices in a shop: a gap here and there, as if just sold.
          if (pick < BARE_SHARE) continue;
          const [key, vessel] = WARES[Math.floor(pick * 97) % WARES.length];
          const room = unit / slots;
          let width = Math.min(0.3, depth * 0.9, room * 0.88);
          let side = (slot + 0.5) * room - unit / 2 + (hash(z, x, row + slot * 17) - 0.5) * Math.max(0, room - width);
          if (b.fitShelves) {
            width = Math.min(width, unit - 2 * SIDE_THICKNESS);
            if (width <= 0) continue;
            const limit = (unit - width) / 2 - SIDE_THICKNESS;
            side = Math.sign(side) * Math.min(Math.abs(side), Math.max(0, limit));
          }
          place(b, props, key, x, floor + level, z + side, { yaw: pick * 20, width, height: gap * 0.75,
            vessel, support: shelf, level: prop.shelves[row] });
        }
      });
      if (b.fitShelves) emit(b, shelf);
    }
    return true;
  },
};

/** Draw `piece` from `pack` if a scan stands in for it; false leaves it to the procedural drawing. */
export function drawPropPiece(builder, piece, floor, pack) {
  const standIn = pack && STAND_IN[piece.type];
  return Boolean(standIn && standIn(builder, piece, floor, pack.props));
}
