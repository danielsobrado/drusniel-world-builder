import { angularRock, box, hewnBeam, rod, stoneBlock, stoneBox } from '../../../gen/propKit.js';
import { worn } from '../../../gen/wear.js';
import { anvil, quenchTank } from '../../forgeProps.js';
import { brazier, lantern } from '../../kits.js';
import { bellCluster } from '../../umbraFungus.js';

/**
 * What stands in a carved room (roomPlan), one function to a kind. Each is given the piece's place in the room as
 * `{ u, d, size: [along, in], top }`, `spot(u, v, d)` to find a point of the room, `put` for a worn block, the
 * people's own `fittings` and the builder.
 */

/** How far what stands on the floor goes on into it. */
const SUNK = 0.15;
const STONE = 0xffffff, SOOT = 0x3a3634, IRON = 0x4a4038, TIMBER = 0x6a4c34, CLAY = [0x8a6a52, 0x5d5a66, 0x75604c];
const EMBER = '#ff7a2a';

/** A thrown clay pot, a little out of round and leaning. */
function pot(b, at, radius, height) {
  const lean = { x: b.range(-0.03, 0.03) * height, z: b.range(-0.03, 0.03) * height }, up = (share) => ({ x: at.x + lean.x * share, y: at.y - 0.01 + height * share, z: at.z + lean.z * share });
  const clay = CLAY[Math.floor(b.random() * CLAY.length)], rings = [[0, 0.62], [0.45, 1], [0.8, 0.72], [0.9, 0.5], [1, 0.62]];
  for (let index = 1; index < rings.length; index += 1) {
    const [[low, wide], [high, narrow]] = [rings[index - 1], rings[index]];
    b.prop('masonry', worn(rod(up(low), up(high), radius * wide, radius * narrow, 16), { seed: Math.round(at.x * 31 + at.z * 17), amount: radius * 0.14, scale: 5, stain: 0.45 }), clay);
  }
}

/** A block of the room's own rock, left standing when it was cut. */
const ledge = ({ u, d, size, top, put }) => put('carved', [size[0], top + SUNK, size[1]], [u, -SUNK, d], STONE, { edge: 0.4, amount: 0.11 });

/** What gives light on a table: a fungus bed in the deep, candles where there is tallow. */
const TABLE_LIGHTS = {
  bells: ({ b, spot, half, top, d }) => b.prop('glow', bellCluster(spot(half * 0.8, top, d), 4, (lo, hi) => b.range(lo, hi), 1.1), 0xffffff, 0.8),
  candles({ b, spot, half, top, d }) {
    for (const [along, height] of [[0, 0.22], [-0.13, 0.13], [0.1, 0.16]]) {
      const foot = spot(half * 0.8 + along, top, d + along * 0.5), tip = { ...foot, y: foot.y + height };
      b.prop('masonry', worn(rod(foot, tip, 0.032, 0.026, 8), { seed: Math.round(along * 100) + 60, amount: 0.012, scale: 9, stain: 0.1 }), 0xe8dcc0);
      b.flame(tip, { width: 0.07, height: 0.13 });
    }
  },
};

export const CONTENTS = Object.freeze({
  /** A straw mattress, a blanket thrown over its foot end and a bolster, none of them straight. */
  bed(piece) {
    const { u, d, size, top, put, fittings: { bedding: [material, straw, blanket, bolster] } } = piece;
    ledge(piece);
    put(material, [size[0] - 0.16, 0.14, size[1] - 0.3], [u + 0.03, top - 0.02, d], straw, { edge: 0.2, amount: 0.1, scale: 4 }, 0.02);
    put(material, [size[0] + 0.02, 0.1, size[1] * 0.52], [u + 0.04, top + 0.09, d - 0.42], blanket, { edge: 0.14, amount: 0.12, scale: 5 }, -0.06);
    put(material, [size[0] * 0.6, 0.16, 0.3], [u, top + 0.1, d + size[1] / 2 - 0.42], bolster, { edge: 0.16, amount: 0.09, scale: 5 }, 0.12);
  },

  table(piece) {
    const { b, u, d, top, spot, fittings } = piece;
    ledge(piece);
    TABLE_LIGHTS[fittings.table](piece);
    pot(b, spot(u + 0.05, top, d + 0.02), 0.11, 0.2);
    pot(b, spot(u - 0.36, top, d - 0.1), 0.13, 0.09);
  },

  bench: ledge,

  jars({ b, u, d, spot }) {
    for (const [across, along, size] of [[0, 0.3, 0.24], [0.06, -0.28, 0.19], [-0.2, -0.02, 0.15]]) pot(b, spot(u + across, 0, d + along), size, size * 2.1);
  },

  /** A forge fire on a stone bed under a hood that leads its smoke up into the rock. */
  hearth(piece) {
    const { b, u, d, size: [long, deep], top, put, spot, height } = piece;
    ledge(piece);
    for (const side of [-1, 1]) put('carved', [0.34, height * 0.5, deep], [u + side * (long / 2 - 0.17), top, d], STONE, { edge: 0.5, amount: 0.08 });
    put('carved', [long + 0.3, 0.4, deep + 0.2], [u, top + height * 0.5 - 0.1, d], SOOT, { edge: 0.5, amount: 0.08 });
    put('carved', [long * 0.6, height * 0.5, deep * 0.7], [u, top + height * 0.5 + 0.2, d + deep * 0.12], SOOT, { edge: 0.5, amount: 0.1 });
    for (let coal = 0; coal < 16; coal += 1) {
      const size = b.range(0.06, 0.13), at = spot(u + b.range(-0.6, 0.6), top + 0.05, d + b.range(-0.35, 0.35));
      b.prop(coal % 3 ? 'glow' : 'iron', angularRock(size, size * 0.7, size, at, { yaw: b.range(0, 3) }), coal % 3 ? EMBER : 0x221c18, coal % 3 ? 1.6 : 1);
    }
    b.flame(spot(u, top + 0.06, d), { width: 0.95, height: 0.95 });
    b.light(spot(u, top + 0.9, d - deep * 0.7), EMBER, 9, 13, { radius: 1, halo: 0.4 });
  },

  anvil({ b, u, d, spot, put, yaw }) {
    put('timber', [0.62, 0.52, 0.62], [u, 0, d], TIMBER, { edge: 0.3, amount: 0.07 });
    anvil(b, spot(u, 0.52, d), { yaw: yaw + 0.35, scale: 0.62 });
  },

  trough({ b, u, d, size, spot, yaw }) {
    quenchTank(b, spot(u, 0, d), { width: size[1] - 0.1, depth: size[0] - 0.1, yaw: yaw + Math.PI / 2 });
    b.prop('water', box(size[1] - 0.24, 0.02, size[0] - 0.24, spot(u, 0.52, d), yaw + Math.PI / 2));
  },

  /** Hammers and tongs on pegs, and bars of iron leaning in the corner. */
  rack({ b, u, d, size: [, long], top, spot }) {
    for (const v of [top * 0.55, top]) b.prop('timber', hewnBeam(spot(u + 0.12, v, d - long / 2), spot(u + 0.12, v, d + long / 2), 0.1, 0.12, { bevel: 0.02, irregular: 0.3 }), TIMBER);
    for (let tool = 0; tool < 6; tool += 1) {
      const along = d - long / 2 + (tool + 0.5) * long / 6, hang = b.range(0.5, 0.8), head = spot(u, top - 0.05, along), foot = spot(u - 0.04, top - hang, along + b.range(-0.05, 0.05));
      b.prop('timber', rod(head, foot, 0.022, 0.018, 6), TIMBER);
      b.prop('iron', stoneBox(0.1, 0.1, b.range(0.2, 0.32), foot, { bevel: 0.02, irregular: 0.3 }), IRON);
    }
    for (let bar = 0; bar < 4; bar += 1) b.prop('iron', rod(spot(u - 0.2 + bar * 0.07, 0, d - long / 2 + 0.1), spot(u + 0.2, 1.5 + bar * 0.08, d - long / 2 - 0.05 + bar * 0.05), 0.02, 0.02, 5), IRON);
  },

  /** A square column on a base and under a cap, its corners cut back, left standing to carry the mountain. */
  column({ b, u, d, size: [wide], put, height }) {
    const tall = height * 0.9;
    put('carved', [wide, 0.5 + SUNK, wide], [u, -SUNK, d], STONE, { edge: 0.6, amount: 0.07 });
    put('carved', [wide * 0.74, tall - 1.2, wide * 0.74], [u, 0.5, d], STONE, { edge: 0.8, amount: 0.07 });
    put('carved', [wide * 0.56, tall - 1.2, wide * 0.88], [u, 0.5, d], STONE, { edge: 0.8, amount: 0.07 });
    put('carved', [wide * 0.88, tall - 1.2, wide * 0.56], [u, 0.5, d], STONE, { edge: 0.8, amount: 0.07 });
    put('bronze', [wide * 0.96, 0.16, wide * 0.96], [u, tall - 0.92, d], STONE, { edge: 0.6, amount: 0.03 });
    put('carved', [wide * 0.98, 0.5, wide * 0.98], [u, tall - 0.76, d], STONE, { edge: 0.6, amount: 0.06 });
    put('carved', [wide * 1.16, height - tall + 0.5, wide * 1.16], [u, tall - 0.26, d], STONE, { edge: 0.6, amount: 0.06 });
    b.random();
  },

  /** The high seat: two steps, a chair of one stone with a stepped back, and a fire on either hand. */
  seat({ b, u, d, size: [wide, deep], top, put, spot, fittings }) {
    put('carved', [wide, top / 2 + SUNK, deep], [u, -SUNK, d], STONE, { edge: 0.7, amount: 0.05 });
    put('carved', [wide * 0.74, top, deep * 0.72], [u, 0, d + deep * 0.12], STONE, { edge: 0.7, amount: 0.05 });
    put('carved', [1.2, 0.55, 0.95], [u, top, d + deep * 0.2], STONE, { edge: 0.5, amount: 0.05 });
    for (const [width, tall] of [[1.7, 1.7], [1.2, 2.5], [0.6, 3.1]]) put('carved', [width, tall, 0.4], [u, top, d + deep * 0.38], STONE, { edge: 0.6, amount: 0.05 });
    for (const side of [-1, 1]) {
      put('carved', [0.26, 1, 1], [u + side * 0.72, top, d + deep * 0.2], STONE, { edge: 0.5, amount: 0.05 });
      brazier(b, spot(u + side * 2.5, 0, d - deep * 0.1), { tint: fittings.fire, intensity: 5, range: 16, size: 0.85, trimMaterial: 'carved', bronzeRim: true });
    }
    put('bronze', [0.5, 0.5, 0.06], [u, top + 1.9, d + deep * 0.28], STONE, { edge: 0.3, amount: 0.02 }, 0);
  },

  /** The council's table, with benches down both sides and what was last eaten on it. */
  board({ b, u, d, size: [wide, long], top, put, spot }) {
    put('timber', [wide * 0.56, 0.12, long], [u, top - 0.12, d], TIMBER, { edge: 0.5, amount: 0.05, stain: 0.5 });
    for (const share of [-0.4, 0, 0.4]) put('carved', [wide * 0.4, top - 0.12 + SUNK, 0.5], [u, -SUNK, d + long * share], STONE, { edge: 0.4, amount: 0.06 });
    for (const side of [-1, 1]) {
      put('timber', [0.34, 0.1, long * 0.94], [u + side * wide * 0.42, 0.38, d], TIMBER, { edge: 0.5, amount: 0.06, stain: 0.5 });
      for (const share of [-0.36, 0.36]) put('timber', [0.26, 0.4, 0.2], [u + side * wide * 0.42, 0, d + long * share], TIMBER, { edge: 0.3, amount: 0.04 });
    }
    for (let place = 0; place < 9; place += 1) pot(b, spot(u + b.range(-0.4, 0.4), top, d + long * (place / 9 - 0.44)), b.range(0.06, 0.12), b.range(0.1, 0.24));
  },

  /** The bronze doors to the world outside, shut. */
  doors({ b, u, d, size: [wide], top, put, spot }) {
    for (const side of [-1, 1]) {
      const middle = u + side * wide / 4, leaf = wide / 2 - 0.05;
      put('bronze', [leaf, top, 0.22], [middle, 0, d], STONE, { edge: 0.8, amount: 0.04, stain: 0.45 });
      for (const share of [0.12, 0.5, 0.86]) put('iron', [leaf * 0.94, 0.26, 0.12], [middle, top * share, d - 0.15], IRON, { edge: 0.6, amount: 0.03, stain: 0.5 });
      for (const share of [0.12, 0.5, 0.86]) for (const along of [-0.4, -0.13, 0.13, 0.4]) b.prop('iron', angularRock(0.05, 0.05, 0.05, spot(middle + leaf * along, top * share + 0.13, d - 0.23), { detail: 0, flatBottom: 0 }), IRON);
      b.prop('bronze', rod(spot(u + side * 0.24, 1.1, d - 0.26), spot(u + side * 0.24, 1.75, d - 0.26), 0.045, 0.045, 8), 0xe0c090);
      b.prop('masonry', stoneBlock(0.5, top + 0.2, 0.5, spot(u + side * (wide / 2 + 0.2), 0, d), { bevel: 0.06, irregular: 0.2 }), STONE);
    }
  },
});

/** The lamp that hangs in a room from its vault. */
export function hangLamp({ b, spot, height, middle, tint }) {
  const lamp = spot(0.15, height * 0.7, middle), hook = spot(0.1, height, middle);
  b.prop('iron', rod(hook, { ...lamp, y: lamp.y + 0.2 }, 0.016, 0.016, 5), IRON);
  lantern(b, lamp, { tint, intensity: 9, range: 11, halo: 0.7 });
}
