import { angularRock, beam, box, rod } from '../../../gen/propKit.js';
import { worn } from '../../../gen/wear.js';
import { lantern } from '../../kits.js';
import { bellCluster } from '../../umbraFungus.js';

/** The one room of a home that stands open, metres: half its width, its depth and its height. */
const ROOM = Object.freeze({ half: 2.3, deep: 5.5, height: 3.6 });
/** Rock left between the room's vault and the top of the house. */
const ROOF = 0.9;
/** How near a wall, and how near the sides of the door, a walker's middle may come. */
const WALL = 0.3, JAMB = 0.22;
const LEAF = 0.08, LEAF_GAP = 0.06;
/** How far what stands on the floor goes on into it. */
const SUNK = 0.15;
/** The straps of a door stand this far off its leaf's own line, which is dented. */
const STRAP_OUT = 0.055;
const BEDDING = Object.freeze({ straw: 0xb09a6a, blanket: 0x7a6a94, bolster: 0xa89f90 });
const STONE = 0xffffff, IRON = 0x4a4038, CLAY = [0x8a6a52, 0x5d5a66, 0x75604c];

/**
 * What was left standing when the room was cut, or stands against its walls: `[from, to]` along the room and in from
 * its back wall, its top, and what is on it.
 */
const FURNITURE = Object.freeze([
  { along: [-2.35, -1.2], in: [-0.1, 2.15], top: 0.46, bed: true },
  { along: [0.85, 2.35], in: [-0.1, 0.7], top: 0.82, table: true },
  { along: [1.8, 2.35], in: [1.5, 3.1], top: 0.44 },
  { along: [-2.1, -1.5], in: [2.9, 4], top: 0, jars: true },
]);
/** Crumbs of rock off the walls, swept to their feet. */
const CRUMBS = 9;

/** The room of a house `height` metres tall. */
export const roomFor = ({ height }) => ({ ...ROOM, height: Math.min(ROOM.height, height - ROOF) });

/** The room's cross-section: a floor, upright walls and a low vault, counter-clockwise from its left foot. */
function profile({ half, height }) {
  const side = [[half, 0], [half, height * 0.75], [half * 0.62, height * 0.95]];
  return [[-half, 0], [0, 0], ...side, [0, height], ...side.map(([u, v]) => [-u, v]).reverse().slice(0, -1)];
}

/**
 * Draws the room behind a door: its walls, the open leaf and what it is furnished with.
 * @param {{ b: object, skin: import('./CarvedSkin.js').CarvedSkin, tint: string }} draw
 * @param {object} home with its `room`
 * @param {{ ring: number[][], depth: number }} door the outline of its opening and where it comes out into the room
 */
export function drawRoom({ b, skin, tint }, home, { ring, depth }) {
  const { room, yaw } = home, { half, deep, height } = room, back = depth + deep;
  skin.hollow(profile(room), ring, depth, back, (v) => 0.95 - 0.3 * v / height);
  const wide = Math.max(...ring.map(([u]) => u)) * 2;
  skin.leaf(ring.map(([u, v]) => [u + wide + LEAF_GAP, v]), depth, LEAF);
  ironwork(b, skin, ring, wide, depth);
  let seed = b.seed;
  /** A worn block of a size, its foot's middle `u` along and `d` in, turned `turn` off the room's own line. */
  const put = (material, [w, h, t], [u, v, d], tone, look = {}, turn = 0) => {
    const { x, y, z } = skin.host(u, v, d);
    b.prop(material, worn(box(w, h, t, { x, y: y + h / 2, z }, yaw + turn), { seed: seed += 1, ...look }), tone);
  };
  for (const { along: [from, to], in: [near, far], top, bed, table, jars } of FURNITURE) {
    const u = (from + to) / 2, d = back - (near + far) / 2, size = [to - from, far - near];
    if (top) put('carved', [size[0], top + SUNK, size[1]], [u, -SUNK, d], STONE, { edge: 0.4, amount: 0.11 });
    if (bed) {
      // A straw mattress, a blanket thrown over its foot end and a bolster, none of them straight.
      put('loam', [size[0] - 0.16, 0.14, size[1] - 0.3], [u + 0.03, top - 0.02, d], BEDDING.straw, { edge: 0.2, amount: 0.1, scale: 4 }, 0.02);
      put('loam', [size[0] + 0.02, 0.1, size[1] * 0.52], [u + 0.04, top + 0.09, d - 0.42], BEDDING.blanket, { edge: 0.14, amount: 0.12, scale: 5 }, -0.06);
      put('loam', [size[0] * 0.6, 0.16, 0.3], [u, top + 0.1, d + size[1] / 2 - 0.42], BEDDING.bolster, { edge: 0.16, amount: 0.09, scale: 5 }, 0.12);
    }
    if (table) {
      b.prop('glow', bellCluster(skin.host(half * 0.8, top, d), 4, (lo, hi) => b.range(lo, hi), 1.1), 0xffffff, 0.8);
      pot(b, skin.host(u + 0.05, top, d + 0.02), 0.11, 0.2);
      pot(b, skin.host(u - 0.36, top, d - 0.1), 0.13, 0.09);
    }
    if (jars) for (const [across, along, size] of [[0, 0.3, 0.24], [0.06, -0.28, 0.19], [-0.2, -0.02, 0.15]]) pot(b, skin.host(u + across, 0, d + along), size, size * 2.1);
  }
  for (let crumb = 0; crumb < CRUMBS; crumb += 1) {
    const side = crumb % 2 ? 1 : -1, size = b.range(0.04, 0.13);
    b.prop('carved', angularRock(size, size * 0.6, size * 0.8, skin.host(side * (half - b.range(0.08, 0.22)), size * 0.3, depth + b.range(0.4, deep - 0.3)), { yaw: b.range(0, 3) }), STONE);
  }
  const lamp = skin.host(0.15, height * 0.7, depth + deep * 0.52), hook = skin.host(0.1, height, depth + deep * 0.52);
  b.prop('iron', rod(hook, { ...lamp, y: lamp.y + 0.2 }, 0.016, 0.016, 5), IRON);
  lantern(b, lamp, { tint, intensity: 9, range: 11, halo: 0.7 });
}

/** Straps, studs and a ring on the open leaf, rusted unevenly and no longer quite level. */
function ironwork(b, skin, ring, wide, depth) {
  const tall = Math.max(...ring.map(([, v]) => v)), face = depth + LEAF + STRAP_OUT, middle = wide + LEAF_GAP, at = (u, v) => skin.host(u, v, face);
  for (const share of [0.16, 0.42, 0.64]) {
    const v = tall * share, reach = wide * 0.43, sag = b.range(-0.03, 0.03);
    b.prop('iron', worn(beam(at(middle - reach, v), at(middle + reach, v + sag), 0.085, 0.05), { seed: b.seed + Math.round(share * 100), amount: 0.02, stain: 0.6 }), IRON);
    for (const along of [-0.8, -0.27, 0.27, 0.8]) {
      const stud = at(middle + reach * along, v + sag * (along + 1) / 2);
      if (b.random() > 0.12) b.prop('iron', angularRock(0.028, 0.028, 0.028, stud, { detail: 0, flatBottom: 0 }), IRON);
    }
  }
}

/** A thrown clay pot, a little out of round and leaning. */
function pot(b, at, radius, height) {
  const lean = { x: b.range(-0.03, 0.03) * height, z: b.range(-0.03, 0.03) * height }, up = (share) => ({ x: at.x + lean.x * share, y: at.y - 0.01 + height * share, z: at.z + lean.z * share });
  const clay = CLAY[Math.floor(b.random() * CLAY.length)], rings = [[0, 0.62], [0.45, 1], [0.8, 0.72], [0.9, 0.5], [1, 0.62]];
  for (let index = 1; index < rings.length; index += 1) {
    const [[low, wide], [high, narrow]] = [rings[index - 1], rings[index]];
    b.prop('masonry', worn(rod(up(low), up(high), radius * wide, radius * narrow, 16), { seed: Math.round(at.x * 31 + at.z * 17), amount: radius * 0.14, scale: 5, stain: 0.45 }), clay);
  }
}

/** Closes a home's rock to walkers but for its door and the floor of its room; `close(u, d)` takes two ranges on its plan. */
export function closeRound({ half, deep }, { door, depth, reach, near, far }, close) {
  const gap = door / 2 - JAMB, inner = half - WALL, back = depth + deep;
  for (const side of [-1, 1]) {
    const beside = (from) => [side * from, side * reach].sort((a, b) => a - b);
    close(beside(gap), [near, depth + WALL]);
    close(beside(inner), [depth, far]);
  }
  close([-reach, reach], [back - WALL, far]);
  for (const { along: [from, to], in: [, out] } of FURNITURE) close([from - WALL, to + WALL], [back - out - WALL, back]);
}
